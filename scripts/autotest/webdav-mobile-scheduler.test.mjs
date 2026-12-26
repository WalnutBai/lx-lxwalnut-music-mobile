import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const filename = new URL('../../src/core/sync/webdavSync.ts', import.meta.url)
const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText
const profileCode = ts.transpileModule(readFileSync(new URL('../../src/core/playDetailProfile.ts',import.meta.url),'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const profileModule = {}
new Function('exports',profileCode)(profileModule)
const flush = () => new Promise(resolve => setImmediate(resolve))

const fixture = (opts = {}) => {
  const settings = {
    'sync.webdav.url': 'https://example.invalid',
    'sync.webdav.username': 'fixture',
    'sync.webdav.password': 'fixture',
    'sync.webdav.path': '/LX_Music/',
    'sync.webdav.autoSync': true,
    'sync.webdav.syncLists': true,
    'sync.webdav.syncSettings': true,
    'sync.webdav.syncUserApis': true,
    'sync.webdav.syncCookies': true,
    ...opts,
  }
  const app = new EventEmitter()
  const events = new EventEmitter()
  const records = new Map()
  const calls = []
  const reads = []
  const toasts = []
  const tasks = []
  const reactState = { currentState: 'active', addEventListener: (_, cb) => { reactState.listener = cb } }
  const st = { onLists: undefined, localFont: 12, dataReady: true, existingSettings: undefined }
  const update = (map, origin) => {
    const changed = Object.keys(map).filter(key => settings[key] !== map[key])
    Object.assign(settings, map)
    events.emit('configUpdated', changed, map, origin)
  }
  const logs = []
  const mock = {
    '@/core/webdavMusic/logger': { webDAVSyncLog: { info: text => logs.push(text), warn: text => logs.push(text) } },
    'react-native': { AppState: reactState },
    '@/utils/tools': { confirmDialog: async () => true, toast: x => toasts.push(x) },
    '@/core/common': { updateSetting: update },
    '@/core/playDetailProfile': profileModule,
    '@/store/setting/state': { setting: settings },
    '@/store/setting/action': { flushSetting: async () => {
      await st.onIgnoreSave?.()
      if (st.failIgnoreSave) throw Error('fixture save failed')
    } },
    '@/utils/common': { debounce: (fn, delay) => {
      st.debounceDelay = delay
      return () => { if (!tasks.includes(fn)) tasks.push(fn) }
    } },
    'react-native-background-timer': {
      setTimeout: (fn, delay) => { st.statsTask = fn; st.statsDelay = delay; return 1 },
      clearTimeout: () => { st.statsTask = undefined },
    },
    './syncHelpers': {
      webdavSettingDomain: key => key === 'font.fixture' || key === 'quality.fixture' || key === 'playDetail.profiles' || profileModule.playDetailProfileShadowKeys.has(key) ? 'settings' : key === 'theme.fontShadow' || key === 'theme.id' ? 'themes' : undefined,
      webdavSettingItemId: key => key === 'font.fixture' || key === 'quality.fixture' || key === 'playDetail.profiles' || profileModule.playDetailProfileShadowKeys.has(key) ? 'settings:' + key : key === 'theme.id' ? 'themes:pack' : key === 'theme.fontShadow' ? 'themes:' + key : undefined,
      isIgnoredWebDAVItem: id => (settings['sync.webdav.ignoredSettings'] ?? []).includes(id) ||
        ((settings['sync.webdav.ignoredSettings'] ?? []).includes('settings:playDetail.profiles') && profileModule.playDetailProfileShadowKeys.has(id.slice(9))),
      getWebDAVSettingScope: domain => ({
        ignored:(settings['sync.webdav.ignoredSettings'] ?? []).filter(id=>id.startsWith(domain+':')).map(id=>id.slice(domain.length+1)),
        revisions:Object.fromEntries(Object.entries(settings['sync.webdav.ignoredSettingRevisions'] ?? {})
          .filter(([id])=>id.startsWith(domain+':')).map(([id,v])=>[id.slice(domain.length+1),v])),
      }),
      sameWebDAVSettingRevision: (key,before,after) => (before.revisions[key]??0)===(after.revisions[key]??0) &&
        (key==='playDetail.profiles' ? [...profileModule.playDetailProfileShadowKeys].every(k=>(before.revisions[k]??0)===(after.revisions[k]??0)) :
          !profileModule.playDetailProfileShadowKeys.has(key)||(before.revisions['playDetail.profiles']??0)===(after.revisions['playDetail.profiles']??0)),
      isWebDAVIgnoreItem: id => id.startsWith('settings:') || id.startsWith('themes:'),
    },
    './webdavOrdinarySync': { syncOrdinary: async options => {
      calls.push([options.domain, options.mode])
      await st.onOrdinary?.(options)
      return []
    }},
    './webdavStats': { syncPlayStatsMonths: async options => { calls.push(['playStats', options.mode]); return [] } },
    './webdavSharedState': {
      clearSharedReads: () => {},
      contentTarget: (settings, name) => ({ path: settings['sync.webdav.path'] + name, key: settings['sync.webdav.path'] + name }),
      digest: JSON.stringify,
      objectRecord: x => !!x && typeof x === 'object',
      getRecord: async (target, unit = '') => { reads.push(target.key + unit); return records.get(target.key + unit) ?? {} },
      saveRecord: async (target, value, unit = '') => records.set(target.key + unit, value),
      sharedRecordComplete: (local, remote) => ({ local, remote }),
      safeWebDAVFailure: err => err.message,
      WebDAVSyncFailure: Error,
      readTarget: async target => target.path.endsWith('settings.json') && st.existingSettings
        ? { kind: 'present', body: JSON.stringify(st.existingSettings) } : { kind: 'missing' },
      writeTarget: async (target, body) => {
        const next = JSON.parse(body)
        calls.push(['conditionalWrite', target.path, next])
        st.existingSettings = next
        return 'written'
      },
    },
    './webdavPlaylistSync': { syncSharedPlaylists: async options => {
      calls.push(['lists', options.mode])
      return await st.onLists?.(options) ?? []
    } },
    './webdavSharedItems': {
      syncSharedSources: async options => { calls.push(['sources', options.mode]); return [] },
      syncSharedCookies: async options => {
        calls.push(options.onlyCookie ? ['cookies', options.mode, options.onlyCookie] : ['cookies', options.mode])
        const override = await st.onCookies?.(options)
        if (override) return override
        return { rows: [], failures: [], outcomes: Object.fromEntries(['tx','wy','kg'].map(p =>
          [p,{raw: JSON.stringify(settings['common.' + p + '_cookie']), remoteHash:'observed',conflict:false}])) }
      },
    },
    './webdavReadiness': { isWebDAVLocalDataReady: () => st.dataReady },
    './webdavCookies': { WEBDAV_COOKIE_PLATFORMS: ['tx', 'wy', 'kg'], getRawWebDAVCookieState: p => JSON.stringify(settings['common.' + p + '_cookie']) },
  }
  const api = {}
  new Function('require', 'exports', 'global', code)(id => {
    assert.ok(Object.hasOwn(mock, id), id)
    return mock[id]
  }, api, { app_event: app, state_event: events, i18n: { t: key => key } })
  const runDebounced = async () => {
    for (const fn of tasks.splice(0)) fn()
    while (api.getWebDAVSyncStatus().busy) await flush()
  }
  return { api, app, update, settings, calls, toasts, st, tasks, runDebounced, reactState, records, reads, logs }
}

test('ordinary auto-sync shares a 15-second debounce without changing manual sync', async () => {
  const f = fixture()
  assert.equal(f.st.debounceDelay, 15_000)
  f.app.emit('webdavSyncChanged', 'lists')
  f.update({ 'font.fixture': 16 })
  assert.equal(f.tasks.length, 1)
  assert.deepEqual(f.calls, [])
  await f.runDebounced()
  assert.deepEqual(f.calls, [['lists', 'sync'], ['settings', 'sync']])
  await f.api.manualSyncBackup()
  assert.ok(f.calls.length > 2)
})

test('an old download-record switch cannot schedule or select WebDAV transfers', async () => {
  const f = fixture({
    'sync.webdav.syncDownloadTasks': true,
    'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false, 'sync.webdav.syncSettings': false, 'sync.webdav.syncUserApis': false,
  })
  f.app.emit('webdavSyncChanged', 'downloadTasks')
  assert.equal(f.tasks.length, 0)
  await f.api.triggerScheduledWebDAVSync()
  await f.api.manualSyncBackup()
  await f.api.manualUploadBackup()
  await f.api.manualDownloadBackup()
  assert.deepEqual(f.calls, [])
  assert.equal(f.records.size, 0)
  assert.deepEqual(f.toasts, Array(3).fill('请至少选择一项同步内容'))
})

test('system settings and custom sources use their own independent switches', async () => {
  const f = fixture({ 'sync.webdav.syncUserApis': false, 'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false })
  await f.api.manualSyncBackup()
  assert.deepEqual(f.calls.map(x => x[0]), ['settings'])
  await f.api.manualSyncBackup()
  assert.equal(f.calls.length, 2)
  const sourcesOnly = fixture({ 'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false, 'sync.webdav.syncSettings': false, 'sync.webdav.syncUserApis': true })
  await sourcesOnly.api.manualSyncBackup()
  assert.deepEqual(sourcesOnly.calls.map(x => x[0]), ['sources'])
})

test('realtime changes sync only that domain; preserve a new user edit during manual sync', async () => {
  const f = fixture({ 'sync.webdav.syncUserApis': true })
  f.st.onLists = () => {
    f.st.localFont = 14
    f.update({ 'font.fixture': 14 })
    f.app.emit('webdavSyncChanged', 'lists')
  }
  await f.api.manualSyncBackup()
  assert.ok(f.tasks.length)
  f.st.onLists = undefined
  const before = f.calls.length
  await f.runDebounced()
  assert.deepEqual(f.calls.slice(before).map(x => x[0]), ['settings', 'lists'])
  f.update({ 'font.fixture': 15 })
  f.st.localFont = 15
  const again = f.calls.length
  await f.runDebounced()
  assert.deepEqual(f.calls.slice(again).map(x => x[0]), ['settings'])
})

test('isolated failure leaves other items successful and does not retry-loop', async () => {
  const f = fixture({ 'sync.webdav.syncUserApis': false, 'sync.webdav.syncCookies': false })
  f.st.onLists = () => { throw new Error('mock timeout') }
  await f.api.manualSyncBackup()
  assert.deepEqual(f.calls.map(x => x[0]), ['lists', 'settings'])
  assert.equal(f.tasks.length, 0)
  assert.match(f.api.getWebDAVSyncStatus().failures[0], /mock timeout/)
  f.app.emit('webdavSyncChanged', 'lists')
  await f.runDebounced()
  assert.equal(f.calls.filter(c => c[0] === 'settings').length, 1)
})

test('realtime startup and foreground pull shared files; off never sends background requests', async () => {
  const f = fixture()
  assert.equal(await f.api.triggerScheduledWebDAVSync(), true)
  assert.deepEqual(f.calls.map(x => x[0]), ['lists', 'sources', 'cookies', 'settings'])
  f.reactState.listener('background')
  f.reactState.listener('active')
  await f.runDebounced()
  assert.deepEqual(f.calls.slice(4).map(x => x[0]), ['lists', 'sources', 'cookies', 'settings'])
  f.update({ 'sync.webdav.autoSync': false })
  f.app.emit('webdavSyncChanged', 'lists')
  await f.runDebounced()
  assert.equal(await f.api.triggerScheduledWebDAVSync(), false)
  assert.equal(f.calls.length, 8)
})

test('foreground callbacks cannot interpret an unhydrated registry as cloud deletion', async () => {
  const f = fixture()
  f.st.dataReady = false
  f.reactState.listener('background')
  f.reactState.listener('active')
  await f.runDebounced()
  assert.equal(await f.api.triggerScheduledWebDAVSync(), false)
  await f.api.manualSyncBackup()
  assert.deepEqual(f.calls, [])
  f.st.dataReady = true
  assert.equal(await f.api.triggerScheduledWebDAVSync(), true)
  assert.ok(f.calls.some(call => call[0] === 'lists'))
})

test('settings-only realtime sync neither scans shared conflict records nor resets pending choices', async () => {
  const f = fixture()
  const row = { id:'lists', title:'song order', local:'A B', remote:'B A' }
  const key = '/LX_Music/playlists.json'
  f.records.set(key, { conflicts:[row], fence:'v1' })
  await f.api.loadWebDAVSyncStatus()
  const before = f.api.getWebDAVSyncStatus().pendingRevision
  f.reads.length = 0
  f.st.localFont = 15
  f.update({'font.fixture':15})
  await f.runDebounced()
  assert.deepEqual(f.reads, ['/LX_Music/settings.json'])
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending, [row])
  assert.equal(f.api.getWebDAVSyncStatus().pendingRevision, before)
  // Same display text but altered actual conflict fence must reset selection.
  f.records.set(key, { conflicts:[row], fence:'v2' })
  await f.api.loadWebDAVSyncStatus()
  assert.equal(f.api.getWebDAVSyncStatus().pendingRevision, before + 1)
})

test('busy startup and repeated foreground triggers survive without pretending data changed', async () => {
  const f=fixture({ 'sync.webdav.syncSettings':false,'sync.webdav.syncUserApis':false })
  let release
  const held=new Promise(resolve=>release=resolve)
  let first=true
  f.st.onLists=async options=>{
    if (!first) return []
    first=false
    assert.equal(options.getRevision(),0)
    await held
    assert.equal(options.getRevision(),0)
    return []
  }
  const running=f.api.manualSyncBackup()
  while(!f.api.getWebDAVSyncStatus().busy) await flush()
  assert.equal(await f.api.triggerScheduledWebDAVSync(),true)
  f.reactState.listener('background');f.reactState.listener('active')
  f.reactState.listener('background');f.reactState.listener('active')
  release()
  await running
  await f.runDebounced()
  assert.deepEqual(f.calls.map(x=>x[0]),['lists','cookies','lists','cookies'])
})

test('statistics schedules from first change and clear promotes to next round',async()=>{
  const f=fixture({ 'sync.webdav.syncPlayStats':true })
  f.app.emit('webdavSyncChanged','playStats',false)
  const scheduled=f.st.statsTask
  assert.equal(f.st.statsDelay,7200000)
  f.app.emit('webdavSyncChanged','playStats',false)
  assert.equal(f.st.statsTask,scheduled)
  assert.equal(f.calls.length,0)
  f.app.emit('webdavSyncChanged','playStats',true)
  assert.equal(f.st.statsTask,undefined)
  await f.runDebounced()
  assert.deepEqual(f.calls.map(x=>x[0]),['playStats'])
})

test('saving all changed connection fields immediately syncs once with the new target', async () => {
  const f = fixture()
  const patch = {
    'sync.webdav.url': 'https://new.invalid',
    'sync.webdav.username': 'new',
    'sync.webdav.password': 'new',
    'sync.webdav.path': '/new/',
  }
  f.st.onLists = options => assert.equal(options.target.path, '/new/playlists.json')
  f.update(patch)
  assert.equal(f.calls[0][0], 'lists', 'start before the three-second debounce')
  while (f.api.getWebDAVSyncStatus().busy) await flush()
  assert.deepEqual(f.calls.map(x => x[0]), ['lists', 'sources', 'cookies', 'settings'])
  assert.equal(f.tasks.length, 0)
  f.update(patch)
  await flush()
  assert.equal(f.calls.length, 4, 'same config is not resynced')
  f.update({ 'font.fixture': 15 })
  assert.equal(f.calls.length, 4, 'ordinary changes are still debounced')
  await f.runDebounced()
  assert.equal(f.calls.at(-1)[0], 'settings')
})

test('configuration save respects disabled automatic sync and empty scope', async () => {
  for (const opts of [
    { 'sync.webdav.autoSync': false },
    { 'sync.webdav.syncLists': false, 'sync.webdav.syncUserApis': false, 'sync.webdav.syncSettings': false, 'sync.webdav.syncCookies': false },
  ]) {
    const f = fixture(opts)
    f.update({ 'sync.webdav.url': 'https://new.invalid', 'sync.webdav.password': 'new' })
    await flush()
    assert.equal(f.calls.length, 0)
    assert.equal(f.tasks.length, 0)
  }
})

test('saving configuration while busy fences the old task and preserves the new queued round', async () => {
  const f = fixture({ 'sync.webdav.syncUserApis': false, 'sync.webdav.syncCookies': false, 'sync.webdav.syncSettings': false })
  let release
  const held = new Promise(resolve => { release = resolve })
  const targets = []
  f.st.onLists = async options => {
    targets.push(options.target.path)
    if (targets.length === 1) {
      await held
      assert.equal(options.isCurrent(), false)
    } else assert.equal(options.isCurrent(), true)
  }
  const previous = f.api.triggerScheduledWebDAVSync()
  while (!targets.length) await flush()
  f.update({ 'sync.webdav.url': 'https://new.invalid', 'sync.webdav.path': '/new/' })
  assert.equal(f.calls.length, 1)
  release()
  await previous
  await f.runDebounced()
  assert.deepEqual(targets, ['/LX_Music/playlists.json', '/new/playlists.json'])
})

test('startup settings migration inherits the old switch only if the independent source switch is absent', async () => {
  const load = (path, mocks) => {
    const text = readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
    const source = ts.transpileModule(text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const exports = {}
    new Function('require', 'exports', source)(id => {
      assert.ok(Object.hasOwn(mocks, id), id)
      return mocks[id]
    }, exports)
    return exports
  }
  const bg = { BG_TUNE_REV: 1, cloneOriginalTune: () => ({}), normalizeBgTune: value => value }
  const constants = { SIDEBAR_NAV_IDS: [], storageDataPrefix: { setting: 'setting', hotSearchRotation: 'hot' }, storageDataPrefixOld: { setting: 'old' } }
  const defaults = load('config/defaultSetting.ts', {
    './constant': constants,
    '@/core/playDetailProfile': { createDefaultPlayDetailProfiles: () => ({}) },
    '@/core/bgTune': bg,
  })
  const key = 'sync.webdav.syncUserApis'
  const oldKey = 'sync.webdav.syncSettings'
  for (const [stored, expected] of [
    [null, false],
    [{ 'sync.webdav.ignoredSettings':['settings:player.playQuality'], 'sync.webdav.ignoredSettingRevisions':{'settings:player.playQuality':2} }, false],
    [{ [oldKey]: true }, true],
    [{ [oldKey]: false }, false],
    [{ [oldKey]: true, [key]: false }, false],
    [{ [oldKey]: false, [key]: true }, true],
  ]) {
    const saved = []
    const { initSetting } = load('config/setting.ts', {
      '@/config/constant': constants,
      '@/config/defaultSetting': { __esModule: true, default: defaults.default },
      '@/plugins/storage': {
        getData: async id => id === 'setting' && stored ? { version: '2.15', ...stored } : null,
        saveData: async (id, value) => saved.push({ id, value }),
        removeData: async () => {},
      },
      '@/core/bgTune': bg, './migrateSetting': {}, './migrate': {},
      '@/store/setting/state': {}, '@/utils/tools': {}, '@/utils': { compareVer: () => 1 },
      '@/utils/cookie': { normalizeWyCookie: value => value },
    })
    const result = await initSetting()
    assert.equal(result.setting[key], expected)
    assert.deepEqual(result.setting['sync.webdav.cookieIntents'], {})
    assert.deepEqual(result.setting['sync.webdav.ignoredSettings'], stored?.['sync.webdav.ignoredSettings'] ?? [])
    assert.deepEqual(result.setting['sync.webdav.ignoredSettingRevisions'], stored?.['sync.webdav.ignoredSettingRevisions'] ?? {})
    assert.equal(saved[0].value[key], expected)
  }
})

const settingConflict = key => ({ id:'settings:'+key, group:'settings', title:key, local:'L', remote:'R' })
const themeConflict = key => ({ id:'themes:'+key, group:'themes', title:key, local:'L', remote:'R' })
const playlistConflict = { id:'lists:name',group:'lists',title:'playlist',local:'L',remote:'R' }

test('ignoring one conflict is persisted locally, retains all neighboring/other rows and never sends a sync request', async () => {
  const f=fixture()
  const a=settingConflict('font.fixture'), b=settingConflict('quality.fixture')
  f.records.set('/LX_Music/settings.json',{conflicts:[a,b],fence:'s'})
  f.records.set('/LX_Music/playlists.json',{conflicts:[playlistConflict],fence:'p'})
  await f.api.loadWebDAVSyncStatus()
  let preview=f.api.getWebDAVSyncStatus()
  const firstRevision=preview.pendingRevision
  assert.deepEqual(new Set(preview.pending.map(row=>row.id)),new Set([a.id,b.id,playlistConflict.id]))
  const ignored=await f.api.setIgnoredWebDAVSetting(a.id,true,firstRevision)
  assert.equal(ignored.revision,firstRevision+1)
  assert.equal(ignored.preserve,true)
  assert.deepEqual(f.settings['sync.webdav.ignoredSettings'],[a.id])
  assert.deepEqual(f.settings['sync.webdav.ignoredSettingRevisions'],{[a.id]:1})
  await f.api.loadWebDAVSyncStatus()
  preview=f.api.getWebDAVSyncStatus()
  assert.deepEqual(new Set(preview.pending.map(row=>row.id)),new Set([b.id,playlistConflict.id]))
  assert.equal(preview.pendingRevision,ignored.revision)
  assert.deepEqual(f.calls,[])
  assert.equal(f.tasks.length,0)
  // An old dialog may not execute a selection after the locally saved ignore.
  await f.api.resolveWebDAVSync({[a.id]:'local',[b.id]:'remote'},firstRevision)
  assert.deepEqual(f.calls,[])
  await f.api.setIgnoredWebDAVSetting(a.id,false)
  await f.api.loadWebDAVSyncStatus()
  assert.deepEqual(f.settings['sync.webdav.ignoredSettings'],[])
  assert.equal(f.settings['sync.webdav.ignoredSettingRevisions'][a.id],2)
  assert.deepEqual(new Set(f.api.getWebDAVSyncStatus().pending.map(row=>row.id)),new Set([b.id,playlistConflict.id]))
  assert.deepEqual(f.calls,[])
  assert.equal(f.tasks.length,0)
})

test('failed ignore persistence rolls back list and revisions, preserving original conflict without scheduling', async () => {
  const f=fixture()
  const a=settingConflict('font.fixture')
  f.records.set('/LX_Music/settings.json',{conflicts:[a],fence:'s'})
  await f.api.loadWebDAVSyncStatus()
  f.st.failIgnoreSave=true
  await assert.rejects(f.api.setIgnoredWebDAVSetting(a.id,true,f.api.getWebDAVSyncStatus().pendingRevision),/fixture save failed/)
  assert.deepEqual(f.settings['sync.webdav.ignoredSettings'],[])
  assert.deepEqual(f.settings['sync.webdav.ignoredSettingRevisions'],{})
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending,[a])
  assert.equal(f.api.getWebDAVSyncStatus().busy,null)
  assert.equal(f.tasks.length,0)
  assert.deepEqual(f.calls,[])
})

test('ignored settings and whole theme resource events do not schedule; independent scalar still shares ordinary 15s debounce', async () => {
  const f=fixture({'sync.webdav.syncThemes':true})
  const a=settingConflict('font.fixture'), p=themeConflict('pack')
  f.records.set('/LX_Music/settings.json',{conflicts:[a],fence:'s'})
  f.records.set('/LX_Music/themes.zip',{conflicts:[p],fence:'t'})
  await f.api.loadWebDAVSyncStatus()
  await f.api.setIgnoredWebDAVSetting(a.id,true,f.api.getWebDAVSyncStatus().pendingRevision)
  await f.api.setIgnoredWebDAVSetting(p.id,true,f.api.getWebDAVSyncStatus().pendingRevision)
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending,[])
  f.update({'font.fixture':12,'theme.id':'local-custom'})
  f.app.emit('webdavSyncChanged','themes')
  assert.equal(f.tasks.length,0)
  f.update({'theme.fontShadow':true})
  f.update({'quality.fixture':1})
  assert.equal(f.tasks.length,1)
  assert.equal(f.st.debounceDelay,15000)
  await f.runDebounced()
  assert.deepEqual(f.calls,[['themes','sync'],['settings','sync']])
})

test('unignore remains available offline without restoring old pending row after switching back to historical target', async () => {
  const id='settings:font.fixture'
  const f=fixture({'sync.webdav.autoSync':false})
  const old=settingConflict('font.fixture'), other=settingConflict('quality.fixture')
  f.records.set('/LX_Music/settings.json',{conflicts:[old,other],fence:'a'})
  f.records.set('/B/settings.json',{conflicts:[old],fence:'b'})
  await f.api.loadWebDAVSyncStatus()
  await f.api.setIgnoredWebDAVSetting(id,true,f.api.getWebDAVSyncStatus().pendingRevision)
  f.update({'sync.webdav.path':'/B/'})
  await flush();await f.api.loadWebDAVSyncStatus()
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending,[])
  f.update({'sync.webdav.url':''})
  await flush()
  assert(await f.api.setIgnoredWebDAVSetting(id,false))
  f.update({'sync.webdav.url':'https://example.invalid','sync.webdav.path':'/LX_Music/'})
  await flush();await f.api.loadWebDAVSyncStatus()
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending,[other])
  assert.equal(f.settings['sync.webdav.ignoredSettingRevisions'][id],2)
  assert.deepEqual(f.calls,[])
  assert.equal(f.tasks.length,0)
})

test('ignored active profile shadow changes do not enqueue their derived profile update; other fields still queue', async () => {
  const key='playDetail.vertical.style.lrcFontSize', profile='playDetail.profiles'
  const f=fixture()
  const a=settingConflict(key), p=settingConflict(profile)
  f.records.set('/LX_Music/settings.json',{conflicts:[a,p],fence:'s'})
  await f.api.loadWebDAVSyncStatus()
  await f.api.setIgnoredWebDAVSetting(a.id,true,f.api.getWebDAVSyncStatus().pendingRevision)
  assert.deepEqual(f.api.getWebDAVSyncStatus().pending,[]) // the old whole-profile preview was for a different range
  f.update({[key]:310,[profile]: {v2_portrait:{lrcFontSize:310}}})
  assert.equal(f.tasks.length,0)
  f.update({'playDetail.style.coverRadius':25,[profile]: {v2_portrait:{lrcFontSize:310,coverRadius:25}}})
  assert.equal(f.tasks.length,1)
  await f.runDebounced()
  assert.deepEqual(f.calls,[['settings','sync']])
})


test('queued normal edits resume after local ignore completes or fails, sharing the ordinary completion path', async () => {
  for (const fail of [false, true]) {
    const f=fixture()
    const a=settingConflict('font.fixture')
    f.records.set('/LX_Music/settings.json',{conflicts:[a],fence:'s'})
    await f.api.loadWebDAVSyncStatus()
    let release
    f.st.onIgnoreSave=async()=>{
      f.st.onIgnoreSave=undefined
      await new Promise(resolve=>release=resolve)
      if (fail) throw Error('fixture save failed')
    }
    const saving=f.api.setIgnoredWebDAVSetting(a.id,true,f.api.getWebDAVSyncStatus().pendingRevision)
    assert.equal(f.api.getWebDAVSyncStatus().busy,'sync')
    f.update({'quality.fixture':1})
    assert.equal(f.tasks.length,0)
    assert.deepEqual(f.calls,[])
    release()
    if(fail) await assert.rejects(saving,/fixture save failed/)
    else assert(await saving)
    assert.equal(f.api.getWebDAVSyncStatus().busy,null)
    assert.equal(f.tasks.length,1)
    assert.deepEqual(f.calls,[])
    await f.runDebounced()
    assert.deepEqual(f.calls,[['settings','sync']])
  }
})

test('renewal is scoped and immediate; a queued credential replaced while busy is not uploaded', async () => {
  const f=fixture()
  f.update({'common.wy_cookie':'new'},'webdav')
  f.app.emit('webdavCookieRenewed','wy')
  while(f.api.getWebDAVSyncStatus().busy) await flush()
  assert.deepEqual(f.calls,[['cookies','sync','wy']])
  let release
  const waiting=new Promise(resolve=>{release=resolve})
  f.st.onLists=()=>waiting
  const manual=f.api.manualSyncBackup()
  await flush()
  f.update({'common.wy_cookie':'renewed-again'},'webdav')
  f.app.emit('webdavCookieRenewed','wy')
  f.update({'common.wy_cookie':'changed-account'},'webdav')
  release([])
  await manual
  while(f.api.getWebDAVSyncStatus().busy) await flush()
  assert.equal(f.calls.filter(x=>x[2]==='wy').length,1)
})

test('startup Cookie sync runs before local list hydration, waits for actual result, and home skips a completed Cookie round', async () => {
  const f = fixture()
  f.st.dataReady = false
  let release, complete = false
  f.st.onCookies = () => new Promise(resolve => { release = resolve })
  const startup = f.api.syncStartupCookies().then(result => { complete = true; return result })
  while (!release) await flush()
  assert.equal(complete, false)
  assert.deepEqual(f.calls, [['cookies','sync']])
  f.st.dataReady = true
  const home = f.api.triggerHomeWebDAVSync()
  await flush()
  assert.equal(complete, false)
  release()
  await startup
  await home
  assert.deepEqual(f.calls.map(x=>x[0]), ['cookies','lists','sources','settings'])
})

test('a startup config change causes a fresh Cookie round, and no request runs with auto disabled', async () => {
  const off = fixture({'sync.webdav.autoSync':false})
  assert.equal(await off.api.syncStartupCookies(), undefined)
  assert.deepEqual(off.calls, [])
  const f = fixture()
  f.st.dataReady = false
  await f.api.syncStartupCookies()
  f.update({'common.wy_cookie':'new'})
  f.st.dataReady = true
  await f.api.triggerHomeWebDAVSync()
  assert.equal(f.calls.filter(x=>x[0]==='cookies').length,2)
})

test('renewal preflight joins an executing full Cookie round rather than the queued acknowledgement', async () => {
  const f = fixture()
  let release, complete = false
  f.st.onCookies = () => new Promise(resolve => {release=resolve})
  const operation=f.api.triggerScheduledWebDAVSync()
  while(!release) await flush()
  const renewal=f.api.prepareWebDAVCookieRenewal('wy',()=>true).then(result=>{complete=true;return result})
  await flush()
  assert.equal(complete,false)
  release()
  const plan=await renewal
  await operation
  assert.equal(plan.remoteHash,'observed')
  assert.equal(f.calls.filter(x=>x[0]==='cookies').length,1)
})

test('failed startup Cookie round is shared by both renewals and home; a later trigger can retry', async () => {
  for (const failure of ['throw','partial']) {
    const f = fixture()
    f.st.dataReady = false
    f.st.onCookies = async () => {
      if (failure === 'throw') throw Error('offline')
      return {rows: [], failures: ['offline'], outcomes:{}}
    }
    const startup = await f.api.syncStartupCookies()
    assert.equal(startup.failures.length,1)
    const qq = await f.api.prepareWebDAVCookieRenewal('tx',()=>true,undefined,startup)
    const wy = await f.api.prepareWebDAVCookieRenewal('wy',()=>true,undefined,startup)
    qq?.finish?.(); wy?.finish?.()
    f.st.dataReady = true
    await f.api.triggerHomeWebDAVSync()
    assert.deepEqual(f.calls.map(x=>x[0]),['cookies','lists','sources','settings'])
    // No retry loop. A manual or subsequent normal trigger may try again.
    await f.runDebounced()
    assert.equal(f.calls.filter(x=>x[0]==='cookies').length,1)
    f.st.onCookies = undefined
    await f.api.manualSyncBackup()
    assert.equal(f.calls.filter(x=>x[0]==='cookies').length,2)
  }
})
test('failed startup does not requeue cookies behind an already busy home task', async () => {
  const f = fixture()
  f.st.onCookies = async () => {throw Error('offline')}
  await f.api.syncStartupCookies()
  let release
  f.st.onLists = () => new Promise(resolve => { release=resolve })
  const busy = f.api.triggerScheduledWebDAVSync()
  while (!release) await flush()
  // A real later trigger has already been explicitly initiated.
  await f.api.triggerHomeWebDAVSync()
  f.st.onLists = undefined; release([])
  await busy
  await f.runDebounced()
  assert.equal(f.calls.filter(x=>x[0]==='cookies').length,2)
})
test('failed startup result is not reused after config or local account changes', async () => {
  const f=fixture()
  f.st.dataReady=false
  f.st.onCookies=async()=>{throw Error('offline')}
  const startup=await f.api.syncStartupCookies()
  f.st.onCookies=undefined
  f.update({'common.wy_cookie':'different'})
  const next=await f.api.prepareWebDAVCookieRenewal('wy',()=>true,undefined,startup)
  next?.finish?.()
  assert.equal(f.calls.filter(x=>x[0]==='cookies').length,2)
})


test('sync diagnostics describe a failed domain without including credentials or URLs', async () => {
  const f = fixture({ 'sync.webdav.username': 'private-user', 'sync.webdav.password': 'private-password', 'common.tx_cookie': 'private-cookie' })
  f.st.onLists = () => { throw new Error('offline') }
  await f.api.manualSyncBackup()
  assert.ok(f.logs.some(line => line.includes('event=sync_round status=start mode=sync trigger=manual')))
  assert.ok(f.logs.some(line => line.includes('event=sync_domain status=failed domain=lists')))
  assert.ok(f.logs.some(line => line.includes('event=sync_round status=complete') && line.includes('failures=1')))
  const text = f.logs.join(' ')
  for (const privateValue of ['private-password', 'private-user', 'private-cookie', 'https://example.invalid', '/LX_Music/']) assert.equal(text.includes(privateValue), false)
})


test('shared diagnostic events reach the real SYNC log filter only when enabled', async () => {
  const setting = { 'common.isEnableLog': true, 'common.isEnableSyncLog': false }
  const lines = []
  const load = (path, mock) => {
    const source = readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
    const exports = {}
    new Function('require', 'exports', code)(id => { assert.ok(id in mock, id); return mock[id] }, exports)
    return exports
  }
  const log = load('utils/log.ts', {
    '@/utils/fs': { temporaryDirectoryPath: '/fixture', existsFile: async () => true, stat: async () => ({size:0}), appendFile: async (_, text) => lines.push(text) },
    'react-native-fs': {}, '@/store/setting/state': {setting}, './debugLog': {getLogFilter:()=>({})},
  })
  await log.init()
  const { webDAVLog, webDAVSyncLog } = load('core/webdavMusic/logger.ts', {'@/utils/log': log})
  webDAVSyncLog.info('event=sync_round status=start')
  assert.equal(lines.length,0)
  setting['common.isEnableSyncLog'] = true
  webDAVLog.info('event=legacy status=start')
  webDAVSyncLog.info('event=sync_round status=start')
  assert.equal(lines.length,1)
  assert.ok(lines[0].includes('INFO [SYNC][webdav] event=sync_round status=start'))
  setting['common.isEnableLog'] = false
  webDAVSyncLog.warn('event=sync_round status=failed')
  assert.equal(lines.length,1)
})
