import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const compile = new Map()
const load = (path, modules = {}, globals = {}) => {
  if (!compile.has(path)) {
    const result = ts.transpileModule(read(path), { fileName: path, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } })
    assert.deepEqual(result.diagnostics, [])
    compile.set(path, result.outputText)
  }
  const module = { exports: {} }
  runInNewContext(compile.get(path), { module, exports: module.exports, require(name) {
    assert.ok(name in modules, 'unmocked ' + name); return modules[name]
  }, ...globals })
  return module.exports
}
const date = (year, month, day = 1) => new Date(year, month - 1, day, 12).getTime()
const item = (id, playedAt, playTime = 30, source = 'tx', musicId = id) => ({
  id: String(id), playedAt, playTime, source, mode: 'online', musicId: String(musicId),
  name: 'Track ' + musicId, singer: 'Artist', album: 'Album', maxTime: 180,
  fingerprint: String(musicId), musicInfo: { id: musicId, name: 'Track ' + musicId, singer: 'Artist', source }, quality: null,
})
const json = value => JSON.parse(JSON.stringify(value))
const keys = (...months) => months.map(month => '@play_stats:' + month)
const fixture = ({ disk = new Map(), now = date(2026, 12, 23) } = {}) => {
  const reads = [], keyScans = [], writes = [], removed = [], events = [], listeners = new Map(), timers = new Map()
  let failWrite, failRemove, failKeys, waitWrite, timer = 0
  const state = { now }
  const storage = {
    getItem: async k => { reads.push(k); return disk.get(k) ?? null },
    getAllKeys: async () => { keyScans.push(1); if (failKeys) throw new Error('injected list failure'); return [...disk.keys()] },
    multiGet: async ks => ks.map(k => { reads.push(k); return [k, disk.get(k) ?? null] }),
    multiSet: async entries => {
      writes.push(entries.map(([k,v]) => [k, Buffer.byteLength(v)]))
      if (entries.some(([k]) => k === failWrite)) throw new Error('injected failure')
      if (waitWrite) { const hold = waitWrite; waitWrite = null; await hold }
      for (const [k,v] of entries) disk.set(k,v)
    },
    multiRemove: async ks => { if (ks.includes(failRemove)) throw new Error('injected remove failure'); removed.push(...ks); ks.forEach(k => disk.delete(k)) },
  }
  let DateMock = class extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])) }
    static now() { return state.now }
  }
  const app_event = { webdavSyncChanged() {}, playStatsUpdated: () => events.push('stats'), playHistoryUpdated: () => events.push('history'),
    on(name, fn) { listeners.set(name, fn) }, off() {} }
  const globals = { Date: DateMock, console: { log() {} }, global: { app_event, state_event: { on() {} } }, setTimeout, clearTimeout }
  const storageModule = load('src/plugins/storage.ts', { '@react-native-async-storage/async-storage': storage, '@/utils/log': { log: { error() {} } } }, globals)
  const prefix = new Proxy({ playStats: '@play_stats', playHistory: '@play_history', boardCovers: '@board', plazaState: '@plaza', hotSearchPool:'@hot' }, { get: (target,key) => target[key] ?? '@' + key })
  const constant = { storageDataPrefix: prefix, DEFAULT_SETTING: {}, LIST_IDS: { TEMP: 'temp', LOVE: 'love' } }
  const data = load('src/utils/data.ts', {
    '@/plugins/storage': storageModule, '@/config/constant': constant,
    'react-native': { AppState: { addEventListener() {} } }, './common': { throttle: fn => fn }, './userApiImport': {}
  }, globals)
  const timerModule = { setTimeout(fn) { timers.set(++timer,fn); return timer }, clearTimeout(id) { timers.delete(id) } }
  const store = load('src/core/player/playStatsStore.ts', {
    'react-native-background-timer': timerModule, '@/utils/data': data,
  }, globals)
  const projects = load('src/core/player/playStatsQuery.ts', { './playStatsStore': store }, globals)
  const agg = load('src/utils/playStatsAggregation.ts', {}, globals)
  const setting = { setting: { 'sync.webdav.url': 'test://scratch', 'sync.webdav.syncPlayStats': true, 'sync.webdav.autoSync': true, 'sync.webdav.autoSyncFrequency': 'startup' } }
  const updateSetting = patch => Object.assign(setting.setting, patch)
  const compat = load('src/core/sync/playHistoryCompat.ts', {'@/utils/data':data})
  const helpers = load('src/core/sync/syncHelpers.ts', {
    '@/core/list': {}, '@/store/list/state': {}, '@/store/setting/state': setting, '@/config/constant': constant,
    '@/utils/data': data, '@/core/player/playStatsStore': store, '@/utils/data/download': {}, '@/store/download/state': { tasks: [] },
    '@/core/oneDrive/auth': {}, '@/core/common': { updateSetting }, '@/core/userApi': {},
    '@/plugins/storage': storageModule, '@/utils/fs': { privateStorageDirectoryPath: '/scratch' },
    '@/utils/nativeModules/musicRecognition': {}, './playHistoryCompat': compat, './listBackupCompat': {},
  }, globals)
  const cloud = new Map(), toasts = []
  const fmt = load('src/core/sync/webdavBackupFormat.ts', { '@/theme/themes/zipUtils': {} }, globals)
  const records = new Map()
  const target = (_, name) => ({ path: '/LX_Music/' + name, key: name })
  const webdav = load('src/core/sync/webdavSync.ts', {
    'react-native': { AppState: { currentState: 'active', addEventListener() {} } },
    './webdavSharedState': {
      contentTarget: target, clearSharedReads() {}, getRecord: async t => records.get(t.key) ?? {},
      saveRecord: async (t, record) => records.set(t.key, record), digest: JSON.stringify,
      sharedRecordComplete: (local, remote) => ({ local, remote }), safeWebDAVFailure: e => e.message,
      readTarget: async t => cloud.has(t.path) ? { kind: 'present', body: cloud.get(t.path) } : { kind: 'missing' },
      objectRecord: x => x != null && typeof x === 'object' && !Array.isArray(x),
    },
    './webdavPlaylistSync': {}, './webdavSharedItems': {}, './webdavCookies': { WEBDAV_COOKIE_PLATFORMS: [] },
    './webdavReadiness': { isWebDAVLocalDataReady: () => true },
    '@/utils/webdav': { uploadFile: async (path, content) => cloud.set(path, content), downloadFile: async path => cloud.get(path) ?? null },
    '@/core/list': {}, './syncHelpers': helpers, '@/utils/tools': { confirmDialog: async () => true, toast: msg => toasts.push(msg) },
    '@/core/common': { updateSetting }, '@/store/setting/state': setting, '@/config/defaultSetting': {},
    '@/core/webdavMusic/logger': { webDAVLog: { error() {} } }, '@/utils/common': { debounce: fn => fn },
    './opQueue': {}, '@/utils/listManage': {}, '@/core/userApi': {}, '@/utils/data/download': {}, '@/store/download/state': { tasks: [] },
    './webdavBackupFormat': fmt, './playHistoryCompat': compat, './listBackupCompat': {},
  }, globals)
  return { disk, reads, keyScans, writes, removed, events, timers, state, storageModule, data, store, projects, agg, helpers, webdav, fmt, cloud, toasts,
    fail(key) { failWrite = key }, failKeys(value) { failKeys = value }, failRemove(key) { failRemove = key }, hold(promise) { waitWrite = promise }, setting }
}
const selection = { playStats: true, lists: false, settings: false, themes: false, images: false, downloadTasks: false, cookies: false, webAccounts: false }
const setMonth = (disk, month, items) => disk.set('@play_stats:' + month, JSON.stringify(items))

test('A01/A02: calendar-year retention and cleanup on cold start and live year rollover', async () => {
  for (const now of [date(2026,1), date(2026,12)]) {
    const f=fixture({now})
    for (const y of [2023,2024,2025,2026]) setMonth(f.disk, y+'-01', [item(y,date(y,1))])
    f.disk.set('@other','unchanged')
    await f.store.loadPlayStats()
    assert.equal(f.disk.has('@play_stats:2023-01'), false)
    assert.equal(f.disk.has('@play_stats:2024-01'), true)
    assert.equal(f.disk.get('@other'), 'unchanged')
    assert.equal(f.store.retentionStart(), new Date(2024,0,1).getTime())
    f.state.now=date(2027,1)
    await f.store.loadPlayStats()
    assert.equal(f.disk.has('@play_stats:2024-01'),false)
    assert.equal(f.disk.has('@play_stats:2025-01'),true)
  }
})

test('A03/A05: migrate and retain 30,001 IDs, durations and full new musicInfo', async () => {
  const f=fixture()
  const records = Array.from({length:30000},(_,i)=>item(i,date(2025+(i%2),1+i%11),i%200))
  records[0].musicInfo=null
  await f.storageModule.saveData('@play_stats',records)
  await f.store.loadPlayStats()
  assert.equal(f.disk.has('@play_stats'),false)
  const fresh = item('new',f.state.now)
  await f.store.addPlayStatsItem(fresh)
  await f.store.flushPlayStats()
  const list=await f.store.getPlayStatsRange()
  assert.equal(list.length,30001)
  assert.equal(new Set(list.map(x=>x.id)).size,30001)
  assert.equal(list.reduce((n,x)=>n+x.playTime,0),records.reduce((n,x)=>n+x.playTime,0)+30)
  assert.equal(list.find(x=>x.id==='0').musicInfo,null)
  assert.ok(list.find(x=>x.id==='1').musicInfo)
  assert.ok(list.find(x=>x.id==='new').musicInfo)
})

test('A04: interrupted migration retries by ID; keeps newer duration',async()=>{
  const f=fixture()
  const a=item('a',date(2026,1)), b=item('b',date(2026,2))
  await f.storageModule.saveData('@play_stats',[a,b])
  f.fail('@play_stats:2026-02')
  await f.store.loadPlayStats()
  assert.ok(f.disk.has('@play_stats'))
  setMonth(f.disk,'2026-01',[{...a,playTime:99}])
  const reboot=fixture({disk:f.disk})
  await reboot.store.loadPlayStats()
  assert.equal(f.disk.has('@play_stats'),false)
  assert.equal((await reboot.store.getPlayStatsRange()).find(x=>x.id==='a').playTime,99)
  assert.equal((await reboot.store.getPlayStatsRange()).length,2)
})

test('A06: normal startup and 120 saves read/write only current month, including restart',async()=>{
  const f=fixture()
  for (const m of ['2024-01','2025-02','2026-11','2026-12']) setMonth(f.disk,m,[item(m,date(+m.slice(0,4),+m.slice(5)))])
  await f.store.loadPlayStats()
  assert.deepEqual(f.reads.filter(x=>x.startsWith('@play_stats:')),keys('2026-12'))
  f.reads.length=0; f.writes.length=0
  const a=await f.store.addPlayStatsItem(item('current',f.state.now))
  for(let i=1;i<=120;i++){ a.playTime=30+i*5; f.store.markPlayStatsDirty(a); await f.store.flushPlayStats() }
  assert.ok(f.reads.every(x=>x==='@play_stats:2026-12'))
  assert.ok(f.writes.flat().every(([k])=>k==='@play_stats:2026-12'))
  const reboot=fixture({disk:f.disk})
  await reboot.store.loadPlayStats()
  assert.equal((await reboot.store.readPlayStatsMonth('2026-12')).find(x=>x.id==='current').playTime,630)
})

test('A07: cross-month and external plays update original buckets',async()=>{
  const f=fixture({now:date(2026,11,30)})
  await f.store.loadPlayStats()
  const a=await f.store.addPlayStatsItem(item('a',f.state.now))
  f.state.now=date(2026,12)
  a.playTime=60; f.store.markPlayStatsDirty(a)
  await f.store.flushPlayStats()
  f.store.finishPlayStatsItem(a)
  await f.store.addPlayStatsItem(item('b',f.state.now))
  await f.store.addPlayStatsItem(item('external',f.state.now),false)
  await f.store.flushPlayStats()
  assert.equal((await f.store.readPlayStatsMonth('2026-11'))[0].playTime,60)
  assert.equal((await f.store.readPlayStatsMonth('2026-12')).length,2)
})

test('A08/A09: monthly aggregate matches original whole-list algorithm across boundaries',async()=>{
  const f=fixture()
  const a=item('a',date(2026,11,30),30,'tx','song'), b=item('b',date(2026,12,1),60,'tx','song')
  const c={...item('c',date(2026,12,2),80),singer:'Other,Artist',album:'Other'}
  const list=[c,b,a]
  const parts=[[c,b],[a]].map(f.agg.summarizeStatsMonth)
  const range=[new Date(2026,0,1).getTime(),new Date(2027,0,1).getTime()]
  const merged=f.agg.combineStatsMonths(parts,f.state.now,range)
  assert.deepEqual(json(merged.summary),json(f.agg.buildSummary(list)))
  assert.equal(merged.summary.distinctSongs,2)
  assert.deepEqual(json(merged.rankTime),json(f.agg.buildTopSongs(list,'time',10)))
  assert.deepEqual(json(merged.topSources),json(f.agg.buildTopSources(list,'time',7)))
  assert.deepEqual(json(merged.habits),json(f.agg.buildHabits(list,2026,0,f.state.now,range)))
  assert.deepEqual(json(f.agg.combineTopItems(parts.map(x=>x.artists),'time',10)),json(f.agg.buildTopArtists(list,'time',10)))
})

test('A10/A18: in-flight saves cannot resurrect active record after delete, clear or replace',async()=>{
  for(const action of ['delete','clear','replace']) {
    const f=fixture()
    const active=await f.store.addPlayStatsItem(item('active',f.state.now))
    let release; f.hold(new Promise(r=>{release=r}))
    const saving=f.store.flushPlayStats()
    await new Promise(setImmediate)
    const mutation=action==='delete' ? f.store.removePlayStatsItem(active.id,active.playedAt) :
      action==='clear' ? f.store.clearPlayStats() : f.store.replacePlayStats([{...active,playTime:12}])
    active.playTime=80;f.store.markPlayStatsDirty(active)
    release(); await saving; await mutation
    active.playTime=200;f.store.markPlayStatsDirty(active)
    await f.store.flushPlayStats()
    const reboot=fixture({disk:f.disk})
    const result=await reboot.store.getPlayStatsRange()
    assert.equal(result.length,action==='replace'?1:0)
    if(action==='replace')assert.equal(result[0].playTime,12)
    await reboot.store.addPlayStatsItem(item('next',f.state.now))
    await reboot.store.flushPlayStats()
    assert.ok((await reboot.store.getPlayStatsRange()).some(x=>x.id==='next'))
  }
})

test('A11/A13: actual backup entry points retain >30k, old format, settings-only restore excludes monthly chunks',async()=>{
  const f=fixture()
  const records=Array.from({length:30001},(_,i)=>item(i,date(2026,1+i%12),i%200))
  await f.store.replacePlayStats(records)
  for (const upload of [()=>f.webdav.triggerScheduledWebDAVSync(),()=>f.webdav.manualUploadBackup()]){
    await upload()
    const file=JSON.parse(f.cloud.get('/LX_Music/play-stats.json'))
    assert.equal(file.data.playStats.length,30001)
    await f.store.clearPlayStats()
    await f.webdav.manualDownloadBackup()
    const restored=await f.store.getPlayStatsRange()
    assert.equal(restored.length,30001)
    assert.equal(restored.reduce((n,x)=>n+x.playTime,0),records.reduce((n,x)=>n+x.playTime,0))
  }
  await f.helpers.restoreBackupData({appStorage:{'@play_stats:2026-01':[], '@___PART_A___@play_stats:2026-010':{__lxRawStorageValue:'bad'},'@another':7}}, {...selection,playStats:false,settings:true})
  assert.equal((await f.store.getPlayStatsRange()).length,30001)
  assert.equal(f.disk.get('@another'),'7')
  f.reads.length=0
  await f.helpers.getAllDataForSync({...selection,playStats:false})
  assert.equal(f.reads.length,0)
})

test('A14: valid empty and missing distinguished from JSON/missing chunk; no partial export',async()=>{
  const f=fixture()
  const [nov,dec]=keys('2026-11','2026-12')
  f.disk.set(nov,'@___PART_A___["missing"]')
  setMonth(f.disk,'2026-12',[item('good',date(2026,12))])
  assert.equal(await f.data.getPlayStatsMonth('2026-09'),null)
  setMonth(f.disk,'2026-10',[])
  assert.equal((await f.data.getPlayStatsMonth('2026-10')).length,0)
  f.disk.set('@play_stats:2026-08','{bad')
  f.disk.set('@play_stats:2026-07','[{}]')
  await assert.rejects(f.data.getPlayStatsMonth('2026-07'))
  await assert.rejects(f.data.getPlayStatsMonth('2026-08'))
  await assert.rejects(f.data.getPlayStatsMonth('2026-11'))
  await f.store.loadPlayStats()
  assert.equal((await f.store.readPlayStatsMonth('2026-12')).length,1)
  await assert.rejects(f.helpers.getAllDataForSync(selection))
  assert.equal(f.disk.get(nov),'@___PART_A___["missing"]')
  await f.webdav.manualUploadBackup()
  assert.equal(f.cloud.size,0)
  f.reads.length=0
  await f.helpers.getAllDataForSync({...selection,playStats:false})
  assert.equal(f.reads.length,0)
})

test('A15: 12 live updates use cached history; deleting old month invalidates only that month',async()=>{
  const f=fixture()
  setMonth(f.disk,'2026-11',[item('old',date(2026,11))])
  const active=await f.store.addPlayStatsItem(item('new',f.state.now))
  const project=f.projects.createMonthProjection(f.agg.summarizeStatsMonth)
  const query=async()=>Promise.all(['2026-12','2026-11'].map(project))
  await query()
  f.reads.length=0
  for(let i=0;i<12;i++){active.playTime++; f.store.markPlayStatsDirty(active); await f.store.flushPlayStats(); await query()}
  assert.equal(f.reads.filter(x=>x==='@play_stats:2026-11').length,0)
  await f.store.removePlayStatsItem('old',date(2026,11))
  assert.equal((await query())[1].songs.length,0)
})

test('A16/A17: older history blocks fallback; cross-month replay groups preserve full time and platform',async()=>{
  const f=fixture()
  setMonth(f.disk,'2026-10',[item('old',date(2026,10))])
  assert.equal((await f.store.getPlayStatsRange(date(2026,11,24),Infinity)).length,0)
  assert.equal(await f.store.hasPlayStats(),true)
  await f.store.clearPlayStats()
  assert.equal(await f.store.hasPlayStats(),false)
  const recent=Array.from({length:19},(_,i)=>item(i,date(2026,12,20-i)))
  const a=item('a',date(2026,12,1),30,'tx','same')
  const b=item('b',date(2026,11,30),30,'tx','same')
  const c=item('c',date(2026,11,29),30,'wy','same')
  const merged=f.agg.getRecentPlays([...f.agg.getRecentPlays([...recent,a],101),...f.agg.getRecentPlays([b,c],101)],21)
  assert.equal(merged[19].playTime,60);assert.equal(merged[20].source,'wy')
  const ninetyNine=Array.from({length:99},(_,i)=>item('id'+i,date(2026,12,23)-i*60000))
  const expanded=f.agg.getRecentPlays([...f.agg.getRecentPlays([...ninetyNine,a],101),...f.agg.getRecentPlays([b,c],101)],101)
  assert.equal(expanded[99].playTime,60);assert.equal(expanded[100].source,'wy')
})

test('A07/A18: collector keeps accruing while first add is queued and flushes on pause', async () => {
  const appEvents = new Map(), stateEvents = new Map(), appState = new Map()
  let tick, position = 0, persisted, flushes = 0, release
  const queued = new Promise(resolve => { release = resolve })
  const playerState = {
    playMusicInfo: { musicInfo: { id: 'fake', source: 'tx', name: 'Synthetic', singer: 'Artist', meta: {} } },
    playInfo: { playerListId: 'fake' }, progress: { maxPlayTime: 180 }, playQuality: null
  }
  const stats = {
    loadPlayStats: async () => {},
    addPlayStatsItem: async entry => { await queued; persisted=entry; return entry },
    flushPlayStats: async () => { flushes++ },
    markPlayStatsDirty() {},
    finishPlayStatsItem() {},
  }
  const collector=load('src/core/init/player/playStats.ts',{
    'react-native': { AppState: { addEventListener(event, fn) { appState.set(event,fn) } } },
    'react-native-background-timer': { setInterval(fn){tick=fn;return 1}, clearInterval(){} },
    '@/store/player/state': playerState,
    '@/store/setting/state': {setting:{'playStats.enableOnline':true,'playStats.minListenSeconds':5}},
    '@/plugins/player': { getPosition: async () => position },
    '@/core/oneDrive/utils': {isOneDriveMusicInfo:()=>false},
    '@/core/xiaomusic/xiaoaiCast': {isCastActive:()=>false},
    '@/core/player/playStatsStore': stats,
  }, { console:{log(){}},global:{ app_event:{on:(k,v)=>appEvents.set(k,v)},state_event:{on:(k,v)=>stateEvents.set(k,v)}} })
  await collector.default()
  appEvents.get('musicToggled')()
  stateEvents.get('playStateChanged')(true)
  await new Promise(setImmediate)
  for(position=1;position<=12;position++){tick();await new Promise(setImmediate)}
  stateEvents.get('playStateChanged')(false)
  appState.get('change')('background')
  appEvents.get('musicToggled')()
  release();await new Promise(setImmediate)
  assert.equal(persisted.playTime,12)
  assert.equal(flushes,2)
})

test('A11/A14: invalid imported stats do not clear valid month or alter legacy history; explicit empty clears only stats',async()=>{
  const f=fixture()
  const good=item('good',f.state.now)
  const history=[{...good,musicInfo:good.musicInfo}]
  await f.store.replacePlayStats([good])
  await f.data.savePlayHistory(history)
  for(const invalid of [[{bad:true}], [good,{bad:true}], {}, null]){
    await assert.rejects(f.helpers.restoreBackupData({playStats:invalid,playHistory:[]},selection))
    assert.equal((await f.store.getPlayStatsRange()).length,1)
    assert.equal((await f.data.getPlayHistory()).length,1)
  }
  const part = f.fmt.parseWebDAVJsonFile('playlists.json', JSON.stringify({version:'2',data:{},playStats:{invalid:true},playHistory:history}))
  await assert.rejects(f.helpers.restoreBackupData(part.data,selection))
  assert.equal((await f.store.getPlayStatsRange()).length,1)
  await f.helpers.restoreBackupData({playStats:[]}, selection)
  assert.equal((await f.store.getPlayStatsRange()).length,0)
  assert.equal((await f.data.getPlayHistory()).length,1)
  await f.helpers.restoreBackupData({playHistory:history},selection)
  assert.equal((await f.store.getPlayStatsRange()).length,1)
})

test('A09/A14: a damaged historic shard does not prevent local daily/radio playback',async()=>{
  const f=fixture()
  f.disk.set('@play_stats:2026-11','{bad JSON')
  setMonth(f.disk,'2026-12',[item('play',f.state.now,30,'local','a')])
  const store = f.store
  const setting = {setting:{}}
  const localRec = load('src/core/localRec/index.ts', {
    '@/core/common': {updateSetting:patch=>Object.assign(setting.setting,patch)},
    '@/store/setting/state':setting,
    '@/core/player/playStatsStore':store
  }, {console:{log(){}}})
  const songs=[{id:'a',name:'A',singer:'Artist'},{id:'b',name:'B',singer:'Artist'}]
  assert.equal((await localRec.buildProfile()).totalPlayed,1)
  assert.equal((await localRec.getDailySongs(songs)).length,2)
  assert.equal((await localRec.generateRadioSongs(songs)).length,2)
})

test('A15: LocalMusic actual range builder caches derived historical data, refreshes deleted month',async()=>{
  const f=fixture()
  const a=item('old',date(2026,11,30),30,'local','same'), b=item('current',f.state.now,60,'local','same')
  setMonth(f.disk,'2026-11',[a])
  const active=await f.store.addPlayStatsItem(b)
  const source=read('src/screens/Home/Views/LocalMusic/views/MainTab.tsx')
  // Exercise the real non-UI builder, not a second implementation.
  const excerpt=source.slice(source.indexOf('const rangeStartTime ='),source.indexOf('export default memo'))+'\nexport {createStatsView}'
  const result=ts.transpileModule(excerpt,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}})
  const module={exports:{}}
  const MockDate=class extends Date {constructor(...args){super(...(args.length?args:[f.state.now]))} static now(){return f.state.now}}
  runInNewContext(result.outputText,{module,exports:module.exports,Date:MockDate,...f.store,...f.projects})
  const build=module.exports.createStatsView()
  const first=await build('all')
  assert.equal(first.plays,2);assert.equal(first.songs,1);assert.equal(first.durationSec,90)
  f.reads.length=0
  for(let i=0;i<12;i++){active.playTime++;f.store.markPlayStatsDirty(active);await f.store.flushPlayStats();await build('all')}
  assert.ok(f.reads.filter(k=>k==='@play_stats:2026-11').length===0)
  assert.equal((await build('all')).durationSec,102)
  await f.store.removePlayStatsItem(a.id,a.playedAt)
  assert.equal((await build('all')).plays,1)
})

test('A08: actual async stats hook ignores old query result after switching selection',async()=>{
  let value, lastQuery, cleanup
  const events=new Map()
  const hooks=load('src/screens/Home/Views/PlayStats/hooks.ts',{
    react:{
      useState(){return [value,next=>{value=next}]},
      useEffect(effect,deps){if(deps[0]!==lastQuery){cleanup?.();lastQuery=deps[0];cleanup=effect()}}
    }
  },{global:{app_event:{on:(k,fn)=>events.set(k,fn),off:k=>events.delete(k)}}})
  let resolveA,resolveB
  const a=()=>new Promise(r=>{resolveA=r})
  const b=()=>new Promise(r=>{resolveB=r})
  hooks.useStatsQuery(a);hooks.useStatsQuery(b)
  resolveB('December');await new Promise(setImmediate)
  resolveA('November');await new Promise(setImmediate)
  assert.equal(hooks.useStatsQuery(b).value,'December')
  cleanup()
})

test('A18: multi-month restore batch failure retains old pending data; cleanup failure never revives committed months',async()=>{
  const f=fixture()
  const oldDec=item('oldDec',date(2026,12)),oldOct=item('oldOct',date(2026,10))
  await f.store.replacePlayStats([oldDec,oldOct])
  const pending=await f.store.addPlayStatsItem(item('pending',f.state.now))
  const newDec=item('newDec',date(2026,12)),newNov=item('newNov',date(2026,11))
  f.fail('@play_stats:2026-11')
  await assert.rejects(f.store.replacePlayStats([newDec,newNov]))
  assert.ok(f.timers.size)
  await f.store.flushPlayStats()
  assert.equal((await f.data.getPlayStatsMonth('2026-12')).length,2)
  f.fail(undefined)
  f.failRemove('@play_stats:2026-10')
  await assert.rejects(f.store.replacePlayStats([newDec,newNov]))
  pending.playTime=999; f.store.markPlayStatsDirty(pending)
  await f.store.flushPlayStats()
  assert.deepEqual(json(await f.data.getPlayStatsMonth('2026-12')).map(x=>x.id),['newDec'])
  assert.deepEqual(json(await f.store.readPlayStatsMonth('2026-12')).map(x=>x.id),['newDec'])
  assert.equal((await f.store.readPlayStatsMonth('2026-10')).length,1)
  f.failRemove(undefined)
  await f.store.replacePlayStats([newDec,newNov])
  assert.equal((await f.store.getPlayStatsRange()).length,2)
})

test('A10: failed historical deletion can be retried and does not alter memory before disk success',async()=>{
  const f=fixture()
  const record=item('old',date(2026,11))
  setMonth(f.disk,'2026-11',[record])
  f.fail('@play_stats:2026-11')
  await assert.rejects(f.store.removePlayStatsItem(record.id,record.playedAt))
  assert.equal((await f.store.readPlayStatsMonth('2026-11')).length,1)
  f.fail(undefined)
  await f.store.removePlayStatsItem(record.id,record.playedAt)
  assert.equal((await f.store.readPlayStatsMonth('2026-11')).length,0)
  assert.equal((await f.data.getPlayStatsMonth('2026-11')).length,0)
})

test('A10/A18: deleting one record while another finishes preserves the final duration',async()=>{
  const f=fixture()
  const old=item('old',date(2026,12))
  await f.store.replacePlayStats([old])
  const current=await f.store.addPlayStatsItem(item('current',f.state.now))
  let release; f.hold(new Promise(r=>{release=r}))
  const removing=f.store.removePlayStatsItem(old.id,old.playedAt)
  await new Promise(setImmediate)
  current.playTime=90; f.store.markPlayStatsDirty(current); f.store.finishPlayStatsItem(current)
  release(); await removing
  await f.store.flushPlayStats()
  const disk=await f.data.getPlayStatsMonth('2026-12')
  assert.equal(disk.length,1);assert.equal(disk[0].playTime,90)
})

const overviewQueries = f => {
  const source = read('src/screens/Home/Views/PlayStats/views/Overview.tsx')
  // Run the real four query callbacks (with lightweight React hook substitutes).
  const excerpt = source.slice(source.indexOf('  const oldest = retentionStart(now)'), source.indexOf('  const recent = recentResult.slice'))
  const result = ts.transpileModule(excerpt, { compilerOptions: { target: ts.ScriptTarget.ES2020 } })
  const now = f.state.now
  const [start, end] = f.agg.getMonthRange(new Date(now).getFullYear(), new Date(now).getMonth())
  const queries = []
  runInNewContext(result.outputText, {
    ...f.store, ...f.projects, ...f.agg, now, range: { start, end }, rankBy: 'time', showAllRecent: false,
    useMemo: fn => fn(), useCallback: fn => fn,
    useStatsQuery(query) { queries.push(query()) },
  })
  return Promise.all(queries)
}

test('A15: Overview queries skip absent months, even on an empty install', async () => {
  const reads = []
  for (const months of [[], ['2026-10'], Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0'))]) {
    const f = fixture()
    for (const month of months) setMonth(f.disk, month, [item(month, date(+month.slice(0,4), +month.slice(5)))])
    await f.store.loadPlayStats()
    f.reads.length = 0
    const [period, prefs, , recent] = await overviewQueries(f)
    reads.push(f.reads.filter(k=>k.startsWith('@play_stats:')).length)
    assert.equal(period.summary.playCount, Number(months.includes('2026-12')))
    assert.equal(recent.length, months.length)
    assert.equal(prefs.artists.length, Number(months.length > 0))
    assert.equal(f.keyScans.length, 1)
  }
  assert.deepEqual(reads, [0,2,23])
})

test('A15: month membership follows new dirty data, saves, empty months, restore and clear', async () => {
  const f = fixture()
  await f.store.loadPlayStats()
  const november = '2026-11'
  const project = f.projects.createMonthProjection(items => items.length)
  assert.equal(await project(november), 0)
  f.reads.length = 0
  const entry = await f.store.addPlayStatsItem(item('new-month', date(2026,11)), false)
  assert.equal((await f.store.getPlayStatsRange()).length, 1)
  assert.equal(await project(november), 1)
  assert.equal(f.reads.length, 0)
  await f.store.flushPlayStats() // historical month is saved and evicted from resident storage
  assert.equal((await f.store.readPlayStatsMonth(november))[0].id, entry.id)
  await f.store.removePlayStatsItem(entry.id, entry.playedAt)
  f.reads.length = 0
  assert.equal((await f.store.readPlayStatsMonth(november)).length, 0)
  assert.ok(f.reads.includes('@play_stats:' + november)) // stored, explicit empty month is still read
  await f.store.replacePlayStats([item('restored', date(2025,2))])
  f.reads.length = 0
  assert.equal((await f.store.readPlayStatsMonth(november)).length, 0)
  assert.equal(f.reads.length, 0)
  assert.equal((await f.store.getPlayStatsRange())[0].id, 'restored')
  await f.store.clearPlayStats()
  f.reads.length = 0
  assert.equal(await f.store.hasPlayStats(), false)
  assert.equal((await f.store.getPlayStatsRange()).length, 0)
  assert.equal(f.reads.length, 0)
  assert.equal(f.keyScans.length, 1)
})

test('A14: failed key scan or uncertain write never masquerades as an absent month', async () => {
  const f = fixture()
  setMonth(f.disk, '2026-10', [item('old', date(2026,10))])
  f.failKeys(true)
  await f.store.loadPlayStats()
  assert.equal((await f.store.readPlayStatsMonth('2026-10'))[0].id, 'old')
  f.failKeys(false)
  assert.equal((await f.store.getPlayStatsRange()).length, 1)
  const introduced = item('new', date(2026,11))
  f.fail('@play_stats:2026-11')
  await assert.rejects(f.store.replacePlayStats([introduced]))
  // Model an ambiguous write reaching disk despite its rejected result.
  setMonth(f.disk, '2026-11', [introduced])
  assert.equal((await f.store.readPlayStatsMonth('2026-11'))[0].id, 'new')
})
