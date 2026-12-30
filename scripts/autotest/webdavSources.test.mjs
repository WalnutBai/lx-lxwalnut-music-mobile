import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../../src/core/sync/webdavSources.ts', import.meta.url), 'utf8')
const mergeModule = { exports: {} }
new Function('exports', 'require', 'module', ts.transpileModule(readFileSync(new URL('../../src/core/sync/webdavPlaylistMerge.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText)(mergeModule.exports, require, mergeModule)
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText

const lx = (id, name = id) => ({ id, name, allowShowUpdateAlert: false, autoUpdate: true })
const special = (id) => ({ id, name: id, type: 'musicfree', custom: { untouched: true } })
const script = (value) => `/* @name Test */\nlet value = '${value}'\n`
const payload = (entries) => ({
  list: entries.map(([info]) => info),
  scripts: Object.fromEntries(entries.map(([{ id }, body]) => [id, body])),
})

function fixture() {
  const module = { exports: {} }
  const calls = []
  const mockRequire = name => {
    if (name === './webdavPlaylistMerge') return mergeModule.exports
    if (name === '@/core/userApi') return {
      getUserApiBackupSnapshot: async () => ({ list: [lx('a')], scripts: { a: script('A') } }),
      async applySyncedUserApis(data, before, isCurrent) {
        if (isCurrent && !isCurrent()) throw new Error('stale')
        calls.push({ data, before })
      },
    }
    return require(name)
  }
  new Function('exports', 'require', 'module', compiled)(module.exports, mockRequire, module)
  const api = module.exports
  const prepared = (local, remote, mapping) => {
    const L = api.prepareWebDAVSources(local)
    const R = api.prepareWebDAVSources(remote)
    return [L, R, api.pairSources(L.rows, R.rows, mapping ?? [])]
  }
  return { ...api, calls,
    projectWebDAVSources: input => api.prepareWebDAVSources(input).rows,
    buildWebDAVSourceUpload: (local, remote, mapping) => api.buildWebDAVSourceUpload(...prepared(local, remote, mapping)),
    applyWebDAVSourceDownload: async (local, remote, mapping, isCurrent) => api.applyWebDAVSourceDownload(...prepared(local, remote, mapping), isCurrent),
  }
}

test('normalizes only leading BOM and line endings for script identity; preview executes nothing', async () => {
  const api = fixture()
  const backup = await api.getLocalWebDAVSources()
  const remote = payload([[lx('other'), '\uFEFF' + script('A').replaceAll('\n', '\r\n')]])
  assert.equal(api.projectWebDAVSources(remote)[0].script, script('A'))
  assert.equal(api.projectWebDAVSources(payload([[lx('other'), script('A ')]]))[0].script, script('A '))
  assert.equal(api.sourceMapping(api.projectWebDAVSources(backup), api.pairSources(api.projectWebDAVSources(backup), api.projectWebDAVSources(remote), []))[0].localId, 'a')
  assert.equal((await api.applyWebDAVSourceDownload(backup, remote))[0].cloudId, 'other')
  assert.equal(api.calls.length, 0)
})

test('same-name different scripts are not matched; ambiguous duplicates need a choice', () => {
  const api = fixture()
  const local = payload([[lx('a','same'), script('A')], [lx('b'), script('A')]])
  const remote = payload([[lx('x','same'), script('Z')], [lx('y'), script('A')]])
  assert.deepEqual(api.sourceMapping(api.projectWebDAVSources(local), api.pairSources(api.projectWebDAVSources(local), api.projectWebDAVSources(remote), [])), [])
  assert.equal(api.pairSources(api.projectWebDAVSources(local), api.projectWebDAVSources(remote), []).ambiguous, true)
  assert.equal(api.pairSources(api.projectWebDAVSources(local), api.projectWebDAVSources(remote), [{ localId:'a', cloudId:'y', digest:'old' }]).ambiguous, false)
})

test('upload preserves cloud ID and its local-only entries, metadata, and unknown fields', () => {
  const api = fixture()
  const local = payload([[{ ...lx('local_b'), sourceUrl: 'local-only' }, script('B2')], [lx('local_a'), script('A')], [special('local_x'), 'local-only']])
  const remote = {
    ...payload([[lx('cloud_a'), script('A')], [special('remote_x'), 'remote-only'], [{ ...lx('cloud_b'), external: 1 }, script('B1')], [lx('cloud_delete'), script('D')]]),
    extension: { v: 2 },
  }
  remote.scripts.unmapped = 'keep also'
  const result = api.buildWebDAVSourceUpload(local, remote, [{ localId:'local_b', cloudId:'cloud_b', digest:'old' }])
  assert.deepEqual(result.data.list.map(row => row.id), ['cloud_b', 'remote_x', 'cloud_a'])
  assert.equal(result.data.list[0].external, 1)
  assert.equal(Object.hasOwn(result.data.list[0], 'sourceUrl'), false)
  assert.equal(result.data.scripts.cloud_b, script('B2'))
  assert.equal(result.data.scripts.remote_x, 'remote-only')
  assert.equal(result.data.scripts.unmapped, 'keep also')
  assert.equal(Object.hasOwn(result.data.scripts, 'cloud_delete'), false)
  assert.deepEqual(result.data.extension, { v: 2 })
})

test('download reorders and updates known IDs, preserves local preferences and non-LX rows', async () => {
  const api = fixture()
  const local = payload([[lx('user_api_a'), script('A')], [special('keep'), 'unique'], [{ ...lx('user_api_b'), sourceUrl:'local' }, script('B')], [lx('user_api_delete'), script('D')]])
  const remote = payload([[{ ...lx('cloud_b'), allowShowUpdateAlert:true, sourceUrl: 'remote', autoUpdate:false }, script('B2')], [special('ignore'), 'foreign'], [lx('cloud_a'), script('A')]])
  const mapping = await api.applyWebDAVSourceDownload(local, remote, [
    { localId:'user_api_b', cloudId:'cloud_b', digest:'old' },
  ])
  assert.deepEqual(mapping.map(x => [x.localId, x.cloudId]), [['user_api_b','cloud_b'],['user_api_a','cloud_a']])
  const result = api.calls[0].data
  assert.deepEqual(result.list.map(row => row.id), ['user_api_b','keep','user_api_a'])
  assert.equal(result.list[0].sourceUrl, 'local')
  assert.equal(result.list[0].allowShowUpdateAlert, false)
  assert.equal(result.list[0].autoUpdate, true)
  assert.equal(result.scripts.user_api_b, script('B2'))
  assert.equal(result.scripts.keep, 'unique')
  assert.equal(Object.hasOwn(result.scripts, 'ignore'), false)
})

test('collision never replaces a mobile-only source; an identical reread avoids mutation', async () => {
  const api = fixture()
  const local = payload([[special('user_api_x'), 'opaque content']])
  const remote = payload([[lx('user_api_x'), script('X')]])
  const first = await api.applyWebDAVSourceDownload(local, remote)
  assert.notEqual(first[0].localId, 'user_api_x')
  assert.equal(api.calls[0].data.scripts.user_api_x, 'opaque content')
  const second = await api.applyWebDAVSourceDownload(api.calls[0].data, remote, first)
  assert.deepEqual(second, first)
  assert.equal(api.calls.length, 1)
})

test('malformed collection and invalidated selection do not mutate the local source list', async () => {
  const api = fixture()
  const local = payload([[lx('a'), script('A')]])
  await assert.rejects(api.applyWebDAVSourceDownload(local, { list:[lx('bad')], scripts:{} }), /缺少脚本/)
  await assert.rejects(api.applyWebDAVSourceDownload(local, payload([[lx('b'), 'invalid']]), []), /脚本头/)
  await assert.rejects(api.applyWebDAVSourceDownload(local, payload([[lx('b'), script('B')]]), [], () => false), /stale/)
  assert.equal(api.calls.length, 0)
})

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText
const userApiCode = compile('../../src/core/userApi.ts')
const reconcileCode = compile('../../src/core/apiSourceReconcile.ts')
const storageCode = compile('../../src/plugins/storage.ts')
const dataCode = compile('../../src/utils/data.ts')

function nativeStorageFixture(raw, { pause }) {
  let ready, release
  const entered = new Promise(resolve => { ready = resolve })
  const held = new Promise(resolve => { release = resolve })
  let didPause = false
  async function delay(point, value) {
    if (!didPause && point === pause) {
      didPause = true
      ready()
      await held
    }
    return value
  }
  const native = {
    getAllKeys: async () => [...raw.keys()],
    getItem: async key => delay('getItem', raw.get(key) ?? null),
    multiGet: async keys => delay('multiGet', keys.map(key => [key, raw.get(key) ?? null])),
    multiSet: async entries => { for (const [key, value] of entries) raw.set(key, value) },
    multiRemove: async keys => { for (const key of keys) raw.delete(key) },
  }
  const storage = { exports: {} }
  new Function('exports', 'require', 'module', storageCode)(storage.exports, name => {
    if (name === '@react-native-async-storage/async-storage') return native
    if (name === '@/utils/log') return { log: { error: () => {} } }
    throw new Error(name)
  }, storage)
  const data = { exports: {} }
  new Function('exports', 'require', 'module', dataCode)(data.exports, name => {
    if (name === '@/plugins/storage') return storage.exports
    if (name === '@/config/constant') return { storageDataPrefix: { userApi: 'source_' } }
    if (name === 'react-native') return { AppState: { addEventListener: () => {} } }
    if (name === './common') return { throttle: fn => Object.assign(fn, { flush: () => {} }) }
    if (name === './userApiImport') return { normalizeUserApiUrl: url => url }
    throw new Error(name)
  }, data)
  return { storage: storage.exports, data: data.exports, paused: entered, release }
}


function appFixture(t, rows, currentId, actual = null) {
  const oldAppEvent = global.app_event
  const oldLx = global.lx
  const puts = []
  const removals = []
  const loads = []
  const destroyed = []
  const events = []
  const toasts = []
  const switches = []
  global.lx = {}
  global.app_event = { webdavSyncChanged: name => events.push(name) }
  t.after(() => {
    global.lx = oldLx
    global.app_event = oldAppEvent
  })
  const prefix = 'source_'
  const state = { list: [...rows] }
  const setting = {
    'common.apiSource': currentId,
    'common.apiSourceBySource': { tx: currentId },
    'common.apiSourceMode': 'platform',
  }
  const storage = new Map(rows.map(row => [prefix + row.id, script(row.id)]))
  const reconcileModule = { exports: {} }
  new Function('exports', 'require', 'module', reconcileCode)(reconcileModule.exports, require, reconcileModule)
  const mocks = {
    '@/store/userApi': { state, action: { setUserApiList: list => { state.list = list } } },
    '@/utils/data': {
      getUserApiScript: async id => storage.get(prefix + id),
      replaceUserApiListCache: () => {},
    },
    '@/utils/userApiImport': {},
    '@/utils/request': {},
    '@/utils/nativeModules/userApi': {
      loadScript: data => loads.push(data.id),
      destroyScript: id => destroyed.push(id),
    },
    '@/utils/log': { log: { warn: () => {} } },
    '@/utils/tools': { toast: s => toasts.push(s) },
    '@/plugins/storage': {
      getAllKeys: async () => [...storage.keys()],
      saveDataMultiple: async entries => {
        puts.push(entries)
        for (const [key, value] of entries) storage.set(key, value)
      },
      removeDataMultiple: async keys => {
        removals.push(keys)
        for (const key of keys) storage.delete(key)
      },
    },
    '@/config/constant': { storageDataPrefix: { userApi: prefix } },
    '@/store/setting/state': { setting },
    './common': { updateSetting: patch => Object.assign(setting, patch) },
    './apiSourceReconcile': reconcileModule.exports,
    './linglanApi': { getLinglanApiKey: () => '', LINGLAN_AM_QUALITYS: [] },
    './apiSource': {
      setApiSource: id => {
        switches.push(id)
        setting['common.apiSource'] = id
      },
    },
  }
  if (actual) {
    mocks['@/plugins/storage'] = actual.storage
    mocks['@/utils/data'] = actual.data
  }
  const module = { exports: {} }
  new Function('exports', 'require', 'module', userApiCode)(
    module.exports,
    name => {
      if (!Object.hasOwn(mocks, name)) throw new Error(name)
      return mocks[name]
    },
    module
  )
  return { ...module.exports, state, setting, switches, toasts, loads, destroyed, events, puts, removals }
}

test('actual app apply deletes several sources as one batch, switches once, and does not echo a source event', async t => {
  const rows = ['user_api_a','user_api_b','user_api_c'].map(id => lx(id))
  const f = appFixture(t, rows, rows[0].id)
  const previous = Object.fromEntries(rows.map(({ id }) => [id, script(id)]))
  await f.applySyncedUserApis({ list: [rows[2]], scripts: { [rows[2].id]: previous[rows[2].id] } }, previous)
  assert.deepEqual(f.switches, [rows[2].id])
  assert.deepEqual(f.events, [])
  assert.equal(f.toasts.length, 1)
  assert.match(f.toasts[0], /已自动选择/)
  assert.equal(f.setting['common.apiSourceBySource'].tx, undefined)
  assert.deepEqual(f.puts[0].map(([key]) => key), ['source_'])
  assert.deepEqual(f.removals, [['source_user_api_a','source_user_api_b']])
})

test('actual app apply reloads only the updated active source, retains choice and does not toast', async t => {
  const rows = ['user_api_a','user_api_b'].map(id => lx(id))
  const f = appFixture(t, rows, rows[0].id)
  f.registerUserApiRuntime(rows[0].id, {}, {})
  f.registerUserApiRuntime(rows[1].id, {}, {})
  const previous = Object.fromEntries(rows.map(({ id }) => [id, script(id)]))
  const scripts = { ...previous, [rows[0].id]: script('new') }
  await f.applySyncedUserApis({ list: [...rows].reverse(), scripts }, previous)
  assert.deepEqual(f.switches, [])
  assert.deepEqual(f.events, [])
  assert.deepEqual(f.toasts, [])
  assert.deepEqual(f.loads, [rows[0].id])
  assert.deepEqual(f.destroyed, [rows[0].id])
  assert.equal(f.setting['common.apiSource'], rows[0].id)
  await assert.rejects(f.applySyncedUserApis({ list: rows, scripts }, scripts, () => false), /已变化/)
  assert.equal(f.puts.length, 1)
})

test('a cloud ID outside the native ID alphabet is mapped to a safe local ID', async () => {
  const api = fixture()
  const cloudId = 'user_api_../foreign'
  const result = await api.applyWebDAVSourceDownload(
    { list: [], scripts: {} },
    payload([[lx(cloudId), script('foreign')]])
  )
  assert.equal(result[0].cloudId, cloudId)
  assert.match(result[0].localId, /^user_api_sync_[a-f0-9]{24}$/)
})

function delayedAppFixture(t, rows, pause) {
  const previous = Object.fromEntries(rows.map(({ id }) => [id, script(id)]))
  const raw = new Map([
    ['source_', JSON.stringify(rows)],
    ...Object.entries(previous).map(([id, body]) => ['source_' + id, JSON.stringify(body)]),
  ])
  const actual = nativeStorageFixture(raw, { pause })
  return { ...appFixture(t, rows, '', actual), previous, ...actual }
}

test('local reorder started during actual cloud multiGet commits afterward without bringing back a remotely removed source', async t => {
  const rows = ['user_api_a', 'user_api_b', 'user_api_c'].map(id => lx(id))
  const [a, b, c] = rows
  const d = lx('user_api_d')
  const f = delayedAppFixture(t, rows, 'multiGet')
  const cloud = f.applySyncedUserApis({
    list: [{ ...a, name: 'new cloud A' }, d, b],
    scripts: { [a.id]: script('new cloud A'), [d.id]: script('D'), [b.id]: f.previous[b.id] },
  }, f.previous, () => !f.events.length)
  await f.paused
  const local = f.reorderUserApi([b, c, a])
  const localCommittedBeforeCloud = await Promise.race([
    local.then(() => true),
    new Promise(resolve => setImmediate(() => resolve(false))),
  ])
  f.release()
  await Promise.all([cloud, local])
  assert.equal(localCommittedBeforeCloud, false)
  assert.deepEqual(f.events, ['userApis'])
  assert.deepEqual(f.state.list.map(row => row.id), [b.id, d.id, a.id])
  const snapshot = await f.getUserApiBackupSnapshot()
  assert.deepEqual(snapshot.list.map(row => row.id), [b.id, d.id, a.id])
  assert.equal(snapshot.list[2].name, 'new cloud A')
  assert.equal(snapshot.scripts[a.id], script('new cloud A'))
  assert.equal(Object.hasOwn(snapshot.scripts, c.id), false)
})

test('local reorder already inside actual storage wins first and invalidates the stale cloud commit', async t => {
  const rows = ['user_api_a', 'user_api_b'].map(id => lx(id))
  const [a, b] = rows
  const f = delayedAppFixture(t, rows, 'getItem')
  const local = f.reorderUserApi([b, a])
  await f.paused
  const cloud = f.applySyncedUserApis({
    list: rows,
    scripts: { ...f.previous, [a.id]: script('must not apply') },
  }, f.previous, () => !f.events.length)
  const check = assert.rejects(cloud, /已变化/)
  f.release()
  await Promise.all([local, check])
  assert.deepEqual(f.events, ['userApis'])
  const snapshot = await f.getUserApiBackupSnapshot()
  assert.deepEqual(snapshot.list.map(row => row.id), [b.id, a.id])
  assert.equal(snapshot.scripts[a.id], f.previous[a.id])
})

test('a local source preference saved under the same queue is not replaced from an older sync snapshot', async t => {
  const a = lx('user_api_a')
  const f = delayedAppFixture(t, [a], 'getItem')
  const local = f.setUserApiAutoUpdate(a.id, false)
  await f.paused
  const cloud = f.applySyncedUserApis({
    list: [{ ...a, name: 'new cloud metadata' }],
    scripts: { [a.id]: script('new cloud script') },
  }, f.previous)
  f.release()
  await Promise.all([local, cloud])
  const snapshot = await f.getUserApiBackupSnapshot()
  assert.equal(snapshot.list[0].autoUpdate, false)
  assert.equal(snapshot.list[0].name, 'new cloud metadata')
  assert.equal(snapshot.scripts[a.id], script('new cloud script'))
  assert.deepEqual(f.events, [])
})

test('switching target while cloud apply is inside actual storage preflight prevents the write', async t => {
  const a = lx('user_api_a')
  const f = delayedAppFixture(t, [a], 'multiGet')
  let sameTarget = true
  const result = f.applySyncedUserApis(
    { list: [{ ...a, name: 'stale cloud' }], scripts: { [a.id]: script('stale cloud') } },
    f.previous,
    () => sameTarget
  )
  const check = assert.rejects(result, /已变化/)
  await f.paused
  sameTarget = false
  f.release()
  await check
  assert.equal(f.state.list[0].name, a.name)
  const snapshot = await f.getUserApiBackupSnapshot()
  assert.equal(snapshot.list[0].name, a.name)
  assert.equal(snapshot.scripts[a.id], f.previous[a.id])
  assert.deepEqual(f.events, [])
})

test('S02 failed initialization keeps the updated source ID and retries existing runtime, no re-import', async t => {
  const rows = [lx('user_api_a')]
  const f = appFixture(t, rows, rows[0].id)
  f.registerUserApiRuntime(rows[0].id, {}, {})
  const previous = { [rows[0].id]: script('old') }
  const scripts = { [rows[0].id]: script('new') }
  await f.applySyncedUserApis({ list: rows, scripts }, previous)
  f.rejectUserApiRuntime(rows[0].id, new Error('initialization failed'))
  await f.setUserApi(rows[0].id, false)
  assert.deepEqual(f.state.list.map(x => x.id), [rows[0].id])
  assert.deepEqual(f.loads, [rows[0].id, rows[0].id])
  assert.equal(f.puts.length, 1)
})
