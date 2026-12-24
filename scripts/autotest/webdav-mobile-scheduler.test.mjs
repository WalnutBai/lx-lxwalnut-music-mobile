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
  const st = { onLists: undefined, onUpload: undefined, localFont: 12, dataReady: true, existingSettings: undefined }
  const update = map => {
    Object.assign(settings, map)
    events.emit('configUpdated', Object.keys(map), map)
  }
  const mock = {
    'react-native': { AppState: reactState },
    '@/utils/webdav': {
      uploadFile: async (path, body) => {
        calls.push(['uploadFile', path, JSON.parse(body)])
        await st.onUpload?.()
      },
    },
    '@/utils/tools': { confirmDialog: async () => true, toast: x => toasts.push(x) },
    '@/core/common': { updateSetting: update },
    '@/store/setting/state': { setting: settings },
    '@/utils/common': { debounce: fn => () => { if (!tasks.includes(fn)) tasks.push(fn) } },
    'react-native-background-timer': {
      setTimeout: (fn, delay) => { st.statsTask = fn; st.statsDelay = delay; return 1 },
      clearTimeout: () => { st.statsTask = undefined },
    },
    './syncHelpers': { webdavSettingDomain: key => key === 'font.fixture' ? 'settings' : undefined },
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
      syncSharedCookies: async options => { calls.push(['cookies', options.mode]); return { rows: [], failures: [] } },
    },
    './webdavReadiness': { isWebDAVLocalDataReady: () => st.dataReady },
    './webdavCookies': { WEBDAV_COOKIE_PLATFORMS: ['tx', 'wy', 'kg'] },
  }
  const api = {}
  new Function('require', 'exports', 'global', code)(id => {
    assert.ok(Object.hasOwn(mock, id), id)
    return mock[id]
  }, api, { app_event: app, state_event: events })
  const runDebounced = async () => {
    for (const fn of tasks.splice(0)) fn()
    while (api.getWebDAVSyncStatus().busy) await flush()
  }
  return { api, app, update, calls, toasts, st, tasks, runDebounced, reactState, records, reads }
}

test('an old download-record switch cannot schedule or select WebDAV transfers', async () => {
  const f = fixture({
    'sync.webdav.syncDownloadTasks': true,
    'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false, 'sync.webdav.syncSettings': false,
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

test('legacy split preserves explicit false; only selected system settings use ordinary backup', async () => {
  const f = fixture({ 'sync.webdav.syncUserApis': false, 'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false })
  await f.api.manualSyncBackup()
  assert.deepEqual(f.calls.map(x => x[0]), ['settings'])
  await f.api.manualSyncBackup()
  assert.equal(f.calls.length, 2)
  const old = fixture({ 'sync.webdav.syncLists': false, 'sync.webdav.syncCookies': false })
  await old.api.manualSyncBackup()
  assert.deepEqual(old.calls.map(x => x[0]), ['sources', 'settings'])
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
  f.app.emit('webdavSyncChanged','playStats',['2026-12'],false)
  const scheduled=f.st.statsTask
  assert.equal(f.st.statsDelay,7200000)
  f.app.emit('webdavSyncChanged','playStats',['2026-12'],false)
  assert.equal(f.st.statsTask,scheduled)
  assert.equal(f.calls.length,0)
  f.app.emit('webdavSyncChanged','playStats',['2026-12'],true)
  assert.equal(f.st.statsTask,undefined)
  await f.runDebounced()
  assert.deepEqual(f.calls.map(x=>x[0]),['playStats'])
})
