const assert = require('node:assert/strict')
const fs = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const repo = resolve(process.env.LX02_PATH || process.cwd())
const ts = createRequire(resolve(repo, 'package.json'))('typescript')

function load(path, deps) {
  deps = { '@/core/webdavMusic/logger': { webDAVSyncLog: { info() {}, warn() {}, error() {} } }, ...deps }
  const result = ts.transpileModule(fs.readFileSync(resolve(repo, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', result.outputText)(mod.exports, key => {
    assert.ok(Object.hasOwn(deps, key), `Unexpected dependency: ${key}`)
    return deps[key]
  }, mod)
  return mod.exports
}

function fixture(pauseRead, failWrite = () => false) {
  const lists = { DEFAULT: 'default', LOVE: 'love', TEMP: 'temp' }
  const settings = { LIST_IDS: lists, storageDataPrefix: { list: 'song_', userList: 'lists_', userApi: 'src_' }, DEFAULT_SETTING: {} }
  const values = new Map([['song_love', '[]'], ['lists_', '[]']])
  const writes = []
  let enter, release
  const entered = new Promise(resolve => { enter = resolve })
  const hold = new Promise(resolve => { release = resolve })
  let paused = false
  const delayRead = async keys => {
    if (!paused && pauseRead(keys)) {
      paused = true
      enter()
      await hold
    }
  }
  const disk = {
    getAllKeys: async () => [...values.keys()],
    getItem: async key => { await delayRead([key]); return values.get(key) ?? null },
    multiGet: async keys => { await delayRead(keys); return keys.map(key => [key, values.get(key) ?? null]) },
    multiSet: async entries => {
      if (failWrite(entries)) throw new Error('fixture write failed')
      writes.push(...entries.map(([key, value]) => ({ key, bytes: Buffer.byteLength(value) })))
      for (const [key, value] of entries) values.set(key, value)
    },
    multiRemove: async keys => { for (const key of keys) values.delete(key) },
  }
  const log = { warn() {}, error() {} }
  const storage = load('src/plugins/storage.ts', {
    '@react-native-async-storage/async-storage': disk, '@/utils/log': { log },
  })
  const webdavSetting = { 'sync.webdav.url': 'fixture', 'sync.webdav.username': 'fixture', 'sync.webdav.path': '/' }
  const sharedState = load('src/core/sync/webdavSharedState.ts', {
    'crypto-js': createRequire(resolve(repo, 'package.json'))('crypto-js'),
    '@/plugins/storage': storage, '@/utils/webdav': {},
  })
  const data = load('src/utils/data.ts', {
    '@/core/sync/webdavSharedState': sharedState, '@/store/setting/state': { __esModule: true, default: { setting: webdavSetting } },
    '@/plugins/storage': storage, '@/config/constant': settings, './userApiImport': load('src/utils/userApiImport.ts', {}),
    'react-native': { AppState: { addEventListener() {} } }, './common': { throttle: fn => fn },
  })
  return { values, writes, entered, release, storage, data, settings, log, webdavSetting, sharedState }
}

function playlistFixture(pauseRead, failWrite) {
  const f = fixture(pauseRead, failWrite)
  const setting = f.webdavSetting
  const sharedState = f.sharedState
  const manager = load('src/utils/listManage.ts', {
    '@/utils/data': { ...f.data, overwriteListPosition() {}, overwriteListUpdateInfo() {} },
    '@/utils/common': { arrPush: (dst, src) => dst.push(...src), arrUnshift: (dst, src) => dst.unshift(...src) },
    '@/config/constant': f.settings, '@/store/setting/state': { setting },
    '@/core/sync/webdavSharedState': sharedState,
  })
  let revision = 0
  global.app_event = { webdavSyncChanged() { revision++ }, myListMusicUpdate() {} }
  const { createListEventHub } = load('src/event/listEvent.ts', {
    './Event': load('src/event/Event.ts', {}), '@/utils/data': f.data, '@/utils/listManage': manager,
    '@/config/constant': f.settings, '@/core/list': { setActiveList() {}, setUserList() {} },
    '@/store/list/state': { allList: [] },
  })
  return { ...f, manager, events: createListEventHub(), revision: () => revision, setting, sharedState }
}
const playlist = (...ids) => ({ defaultList: [], userList: [], loveList: ids.map(id => ({ id, name: id })) })
const ids = rows => rows.map(row => row.id)

test('a local favorite during a blocked WebDAV restore persists even after restart', async () => {
  const f = playlistFixture(keys => keys.includes('song_love'))
  const restore = f.events.applyWebDAVLists ? f.events.applyWebDAVLists(async () => ({
    incoming: playlist('A'), previous: playlist(),
  })) : f.events.list_data_overwrite(playlist('A'), true)
  await f.entered
  let finished = false
  const favorite = f.events.list_music_add('love', [{ id: 'B', name: 'B' }], 'bottom').then(() => { finished = true })
  await new Promise(setImmediate)
  const favoriteFinishedBeforeRestore = finished
  f.release()
  await Promise.all([restore, favorite])
  assert.equal(f.revision(), 1)
  f.manager.allMusicList.clear()
  assert.deepEqual(ids(await f.manager.getListMusics('love')), ['A', 'B'])
  assert.equal(favoriteFinishedBeforeRestore, false)
})

for (const initial of [[], ['X']]) test(`play later during a blocked WebDAV restore preserves ${initial.length ? 'existing and restored' : 'restored'} songs`, async () => {
  const f = playlistFixture(() => false)
  await f.events.list_data_overwrite(playlist(...initial), true)
  let release, enter
  const entered = new Promise(resolve => { enter = resolve })
  const hold = new Promise(resolve => { release = resolve })
  const restore = f.events.applyWebDAVLists(async () => {
    enter()
    await hold
    return { incoming: playlist(...initial, 'A'), previous: playlist(...initial) }
  })
  await entered
  global.list_event = f.events
  global.i18n = { t: key => key }
  const messages = []
  const { addPlayLater } = load('src/core/player/playLater.ts', {
    '@/config/constant': f.settings,
    '@/core/player/player': { appendNextPlayBatch() {}, resetRandomNextMusicInfo() {} },
    '@/store/player/state': { playInfo: { playerListId: 'love', playerPlayIndex: 0 } },
    '@/store/setting/state': { setting: {} },
    '@/utils/tools': { toast: value => messages.push(value) },
    '@/core/list': { overwriteListMusics: (...args) => f.events.list_music_overwrite(...args) },
    '@/utils/listManage': f.manager,
  })
  const later = addPlayLater([{ id: 'B', name: 'B' }])
  await new Promise(setImmediate)
  release()
  await Promise.all([restore, later])
  f.manager.allMusicList.clear()
  assert.deepEqual(ids(await f.manager.getListMusics('love')), initial.length ? ['X', 'B', 'A'] : ['A', 'B'])
  assert.deepEqual(messages, ['added_to_play_later'])
})

test('play later does not recreate a user playlist deleted by a queued restore', async () => {
  const f = playlistFixture(() => false)
  const prior = { ...playlist(), userList: [{ id: 'userlist_X', name: 'X', list: [{ id: 'A', name: 'A' }] }] }
  await f.events.list_data_overwrite(prior, true)
  let enter, release
  const entered = new Promise(resolve => { enter = resolve })
  const hold = new Promise(resolve => { release = resolve })
  const restore = f.events.applyWebDAVLists(async () => {
    enter()
    await hold
    return { incoming: playlist(), previous: prior }
  })
  await entered
  global.list_event = f.events
  global.i18n = { t: key => key }
  const messages = []
  const { addPlayLater } = load('src/core/player/playLater.ts', {
    '@/config/constant': f.settings,
    '@/core/player/player': { appendNextPlayBatch() {}, resetRandomNextMusicInfo() {} },
    '@/store/player/state': { playInfo: { playerListId: 'userlist_X', playerPlayIndex: 0 } },
    '@/store/setting/state': { setting: {} },
    '@/utils/tools': { toast: value => messages.push(value) },
  })
  const later = addPlayLater([{ id: 'B', name: 'B' }])
  await new Promise(setImmediate)
  release()
  await Promise.all([restore, later])
  assert.equal(f.manager.userLists.some(list => list.id === 'userlist_X'), false)
  assert.equal(f.values.has('song_userlist_X'), false)
  assert.deepEqual(messages, ['op_failed'])
})

test('a stale WebDAV restore checks again after earlier local writes finish', async () => {
  const f = playlistFixture(keys => keys.includes('song_love'))
  const local = f.events.list_music_add('love', [{ id: 'B', name: 'B' }], 'bottom')
  await f.entered
  const remote = f.events.applyWebDAVLists(async () => f.revision() === 0 ?
    { incoming: playlist('A'), previous: playlist() } : undefined)
  f.release()
  await local
  assert.equal(await remote, false)
  assert.deepEqual(ids(await f.manager.getListMusics('love')), ['B'])
})

function sourceFixture(pauseRead, failWrite) {
  const f = fixture(pauseRead, failWrite)
  const rows = ['a', 'b', 'c', 'd'].map(id => ({ id: 'user_api_' + id, name: id }))
  const prefix = f.settings.storageDataPrefix.userApi
  const state = { list: rows.slice(0, 3) }
  const setting = { 'common.apiSource': 'built-in', 'common.apiSourceMode': 'global' }
  f.values.set(prefix, JSON.stringify(state.list))
  const scripts = Object.fromEntries(rows.map(({ id }) => [id, 'script ' + id]))
  for (const [{id}] of rows.slice(0, 3).map(row => [row])) f.values.set(prefix + id, JSON.stringify(scripts[id]))
  let revision = 0
  global.app_event = { webdavSyncChanged() { revision++ } }
  global.lx = {}
  const loaded = []
  const user = load('src/core/userApi.ts', {
    '@/store/userApi': { state, action: { setUserApiList: next => { state.list = next }, addUserApi: row => { state.list.push(row) } } },
    '@/utils/data': f.data, '@/utils/userApiImport': {}, '@/utils/request': {},
    '@/utils/nativeModules/userApi': {
      destroyScript() {},
      loadScript({ id }) {
        loaded.push(id)
        user.registerUserApiRuntime(id, {}, {})
      },
    }, '@/utils/log': { log: f.log },
    '@/utils/tools': { toast() {} }, '@/plugins/storage': f.storage, '@/config/constant': f.settings,
    '@/store/setting/state': { setting }, './common': { updateSetting() {} },
    './apiSourceReconcile': { planApiSourceReconcile: () => ({}) },
  })
  return { ...f, rows, scripts, user, state, prefix, loaded, revision: () => revision }
}

const sourceScript = value => '/*\n * @name same-name\n */\n// ' + value

test('online and local source imports skip exact duplicates, including within a batch, but allow equal names', async () => {
  const f = sourceFixture(() => false)
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(sourceScript)
  const toasts = []
  const action = load('src/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/action.ts', {
    '@/core/userApi': f.user,
    '@/utils/fs': { readFile: async path => ({ a, b, c, d })[path] },
    '@/utils/data': f.data,
    '@/utils/log': { log: f.log },
    '@/utils/tools': { toast: (...args) => toasts.push(args) },
  })
  global.i18n = { t: (key, args) => ({ key, args }) }
  await action.handleImportLocalFiles(['a'])
  const initial = f.state.list.at(-1)
  const before = f.writes.length
  await action.handleImportScript(a, 'https://example.com/a.js')
  assert.equal(f.writes.length, before)
  assert.equal(f.revision(), 1)
  assert.deepEqual(f.loaded, [initial.id])
  assert.equal(f.state.list.at(-1).sourceUrl, undefined)
  assert.equal(toasts.at(-1)[0].key, 'user_api_import_duplicate_tip')

  await action.handleImportLocalFiles(['b', 'a', 'c', 'c', 'missing'])
  assert.deepEqual(toasts.at(-1)[0], {
    key: 'user_api_import_batch_skipped_tip', args: { success: 2, failed: 1, skipped: 2 },
  })
  const newRows = f.state.list.slice(3)
  assert.equal(newRows.length, 3)
  assert.deepEqual(newRows.map(row => row.name), Array(3).fill('same-name'))
  assert.deepEqual(await Promise.all(newRows.map(row => f.data.getUserApiScript(row.id))), [a, b, c])
  assert.deepEqual(f.loaded, ids(newRows))
  assert.equal(f.revision(), 3)

  await action.handleImportScript(d, 'https://example.com/d.js')
  const last = f.state.list.at(-1)
  assert.equal(last.sourceUrl, 'https://example.com/d.js')
  await action.handleImportLocalFiles(['d'])
  assert.deepEqual(toasts.at(-1)[0], {
    key: 'user_api_import_batch_skipped_tip', args: { success: 0, failed: 0, skipped: 1 },
  })
  assert.equal(f.state.list.length, 7)
  assert.equal(f.loaded.length, 4)
  assert.equal(f.revision(), 4)
})

test('manual source imports skip unreadable old scripts without changing their stored data', async () => {
  const f = sourceFixture(() => false)
  const broken = [
    [f.prefix + f.rows[0].id, 'invalid JSON'],
    [f.prefix + f.rows[1].id, '@___PART_A___["missing-part"]'],
    [f.prefix + f.rows[2].id, '{"invalid":"script"}'],
  ]
  for (const [key, value] of broken) f.values.set(key, value)
  const [a, b] = ['A', 'B'].map(sourceScript)
  const toasts = []
  const action = load('src/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/action.ts', {
    '@/core/userApi': f.user,
    '@/utils/fs': { readFile: async path => ({ a, b })[path] },
    '@/utils/data': f.data,
    '@/utils/log': { log: f.log },
    '@/utils/tools': { toast: (...args) => toasts.push(args) },
  })
  global.i18n = { t: (key, args) => ({ key, args }) }
  await action.handleImportLocalFiles(['a', 'b', 'a'])
  assert.deepEqual(toasts.at(-1)[0], {
    key: 'user_api_import_batch_skipped_tip', args: { success: 2, failed: 0, skipped: 1 },
  })
  assert.deepEqual(f.state.list.slice(0, 3), f.rows.slice(0, 3))
  const added = f.state.list.slice(3)
  assert.deepEqual(await Promise.all(added.map(row => f.data.getUserApiScript(row.id))), [a, b])
  assert.equal(f.revision(), 2)
  assert.deepEqual(f.loaded, ids(added))
  for (const [key, value] of broken) {
    assert.equal(f.values.get(key), value)
    assert.ok(f.writes.every(write => write.key !== key))
  }
  await assert.rejects(f.user.getUserApiBackupSnapshot(true), /Invalid storage data/)
})

test('simultaneous manual source imports check persisted content inside the existing write queue', async () => {
  const f = sourceFixture(keys => keys.includes('src_'))
  const script = sourceScript('A')
  const first = f.user.importUserApi(script)
  await f.entered
  const second = f.user.importUserApi(script, 'https://example.com/a.js')
  f.release()
  assert.deepEqual(await Promise.all([first, second]), [true, false])
  assert.equal(f.state.list.length, 4)
  assert.equal(JSON.parse(f.values.get(f.prefix)).length, 4)
  assert.equal(f.revision(), 1)
  assert.equal(f.loaded.length, 1)
})

test('failed manual source save does not leave a phantom row or stop retry', async () => {
  let fail = true
  const f = sourceFixture(() => false, () => fail)
  const script = sourceScript('A')
  await assert.rejects(f.user.importUserApi(script), /fixture write failed/)
  assert.equal(f.state.list.length, 3)
  assert.equal(f.revision(), 0)
  assert.equal(f.loaded.length, 0)
  fail = false
  assert.equal(await f.user.importUserApi(script), true)
  assert.equal(f.state.list.length, 4)
  assert.equal(JSON.parse(f.values.get(f.prefix)).length, 4)
  assert.equal(f.revision(), 1)
})

test('WebDAV script replacement preserves existing source IDs even if new scripts equal one another', async () => {
  const f = sourceFixture(() => false)
  const a = sourceScript('A')
  const b = sourceScript('B')
  await f.user.importUserApi(a)
  await f.user.importUserApi(b)
  const previous = await f.user.getUserApiBackupSnapshot()
  const [first, second] = previous.list.slice(-2)
  const next = { list: previous.list, scripts: { ...previous.scripts, [second.id]: a } }
  await f.user.applySyncedUserApis(next, previous.scripts)
  assert.deepEqual(ids(f.state.list), ids(previous.list))
  assert.equal(await f.data.getUserApiScript(first.id), a)
  assert.equal(await f.data.getUserApiScript(second.id), a)
  assert.equal(await f.user.importUserApi(a), false)
  assert.equal(f.loaded.at(-1), second.id)
})

test('during a blocked source restore, a local reorder is applied to the new registry without deleting added sources', async () => {
  const f = sourceFixture(keys => keys.includes('src_') && keys.includes('src_user_api_d'))
  const [a, b, c, d] = f.rows
  const previous = { ...f.scripts }
  delete previous[d.id]
  const restore = f.user.applySyncedUserApis({ list: [c, d, a, b], scripts: f.scripts }, previous, () => f.revision() === 0)
  await f.entered
  let finished = false
  const local = f.user.reorderUserApi([b, c, a]).then(() => { finished = true })
  await new Promise(setImmediate)
  const localBeforeRemote = finished
  f.release()
  await Promise.all([restore, local])
  assert.equal(localBeforeRemote, false)
  assert.equal(f.revision(), 1)
  assert.deepEqual(ids(JSON.parse(f.values.get(f.prefix))), [b.id, d.id, c.id, a.id])
  assert.deepEqual(ids(f.state.list), [b.id, d.id, c.id, a.id])
})

test('discard a source restore after an earlier queued local reorder marks the current registry as different', async () => {
  const f = sourceFixture(keys => keys.includes('src_'))
  const [a, b, c] = f.rows
  const local = f.user.reorderUserApi([b, c, a])
  await f.entered
  const remote = f.user.applySyncedUserApis({ list: [c, a, b], scripts: f.scripts }, f.scripts, () => f.revision() === 0)
  f.release()
  await local
  await assert.rejects(remote, /已变化/)
  assert.deepEqual(ids(JSON.parse(f.values.get(f.prefix))), [b.id, c.id, a.id])
})

test('WebDAV restores only changed song-list storage while preserving private lists and directory metadata', async () => {
  const writes = []
  const f = playlistFixture(() => false, entries => { writes.push(...entries); return false })
  const first = { defaultList: [{id:'D'}], loveList: [{id:'A'}], tempList: [],
    userList: [{ id:'private', name:'private', list: [{id:'P'}] }, { id:'gone', name:'gone', list: [{id:'G'}] }] }
  await f.events.list_data_overwrite(first, true)
  writes.length = 0
  const next = { ...first, loveList: [{id:'A'}, {id:'B'}], userList: [{...first.userList[0], name:'kept'}] }
  assert.equal(await f.events.applyWebDAVLists(async () => ({ incoming: next, previous: first })), true)
  assert.deepEqual(writes.filter(([key]) => key.startsWith('song_')).map(([key]) => key), ['song_love'])
  assert.equal(f.values.has('song_gone'), false)
  assert.deepEqual(JSON.parse(f.values.get('song_private')), first.userList[0].list)
  assert.match(f.values.get('lists_'), /kept/)
})

test('failed targeted song write rolls back all prior song data and list deletions', async () => {
  let fail = false
  const f = playlistFixture(() => false, entries => {
    if (fail && entries.some(([key]) => key === 'song_love')) { fail = false; return true }
    return false
  })
  const before = { ...playlist('A'), tempList: [], defaultList: [{id:'D'}],
    userList: [{id:'userlist_deleted', name:'deleted', list:[{id:'X'}]}] }
  await f.events.list_data_overwrite(before, true)
  fail = true
  await assert.rejects(f.events.applyWebDAVLists(async () => ({ previous:before, incoming:{...before,loveList:[{id:'B'}],userList:[]} })))
  f.manager.allMusicList.clear()
  assert.deepEqual(ids(await f.manager.getListMusics('love')), ['A'])
  assert.deepEqual(ids(await f.manager.getListMusics('userlist_deleted')), ['X'])
  assert.deepEqual(ids(await f.manager.getListMusics('default')), ['D'])
})

const music = id => ({ id, name: id, singer: 'fixture', source: 'tx', meta: { songId: id } })
const syncFixture = (f, domain, initial) => {
  const target = f.sharedState.contentTarget(f.webdavSetting, domain === 'playlists' ? 'playlists.json' : 'user_apis.json')
  const legacy = { key: 'unused-legacy', path: '/legacy.json' }
  const state = { body: JSON.stringify({ version: '2', data: initial }), puts: 0 }
  const modules = new Map()
  const dependencies = {
    '@/core/webdavMusic/logger': { webDAVSyncLog: { info() {}, warn() {}, error() {} } },
    '@/plugins/storage': f.storage,
    '@/utils/data': f.data,
    '@/config/constant': f.settings,
    '@/core/userApi': f.user,
    '@/core/common': {},
    '@/store/setting/state': {},
    './webdavCookies': {},
    './webdavCookieIntent': {},
    '@/utils/musicSdk/tx/qqSessionAccess': { captureQQSession: () => assert.fail('source sync must not inspect the QQ session') },
    '@/core/platformAccount': {}, '@/core/platformPlaylistSession': {},
    'crypto-js': createRequire(resolve(repo, 'package.json'))('crypto-js'),
    'crypto-js/sha256': createRequire(resolve(repo, 'package.json'))('crypto-js/sha256'),
    '@/utils/webdav': {
      readSharedFile: async path => path === target.path
        ? { kind: 'present', body: state.body, etag: 'fixture' } : { kind: 'missing' },
      writeSharedFile: async (_path, body, _version, isCurrent) => {
        assert.equal(await isCurrent(), true)
        state.puts++
        state.body = body
        return { kind: 'written', current: { kind: 'present', body } }
      },
    },
  }
  function loadSync(name) {
    if (modules.has(name)) return modules.get(name)
    const modulePath = 'src/core/sync/' + name + '.ts'
    const mod = { exports: {} }
    modules.set(name, mod.exports)
    const result = ts.transpileModule(fs.readFileSync(resolve(repo, modulePath), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    })
    new Function('exports', 'require', 'module', result.outputText)(mod.exports, id => {
      if (Object.hasOwn(dependencies, id)) return dependencies[id]
      assert.ok(id.startsWith('./'), 'Unexpected dependency: ' + id)
      return loadSync(id.slice(2))
    }, mod)
    return mod.exports
  }
  if (f.events) global.list_event = f.events
  const run = domain === 'playlists'
    ? loadSync('webdavPlaylistSync').syncSharedPlaylists
    : loadSync('webdavSharedItems').syncSharedSources
  return { state, run: (mode = 'sync') => run({
    target, legacy, mode, choices: {}, isCurrent: () => true, getRevision: f.revision,
  }) }
}

const priorLists = () => ({
  defaultList: [], loveList: [music('A')], tempList: [],
  userList: [{ id: 'list-A', name: 'fixture', list: [music('B')] }],
})

for (const scenario of ['corrupt directory', 'missing directory', 'missing chunk', 'missing populated list']) {
  test('strict actual playlist sync protects remote against ' + scenario + ' after cache fallback', async () => {
    const f = playlistFixture(() => false)
    const prior = priorLists()
    await f.events.list_data_overwrite(prior, true)
    const remote = syncFixture(f, 'playlists', prior)
    await remote.run()
    const before = remote.state.body
    if (scenario === 'corrupt directory') f.values.set('lists_', 'broken JSON')
    if (scenario === 'missing directory') f.values.delete('lists_')
    if (scenario === 'missing chunk') f.values.set('song_love', '@___PART_A___["missing-part"]')
    if (scenario === 'missing populated list') f.values.delete('song_list-A')
    // Simulate a fresh app reading the broken data through its ordinary fallback.
    await f.manager.getUserLists()
    f.manager.allMusicList.clear()
    await f.manager.getListMusics('love')
    await f.manager.getListMusics('list-A')
    for (const mode of ['sync', 'upload', 'download']) await assert.rejects(remote.run(mode))
    assert.equal(remote.state.puts, 0)
    assert.equal(remote.state.body, before)
  })
}

test('strict actual playlist sync still accepts a newly created empty list and intentional clear/delete', async () => {
  const f = playlistFixture(() => false)
  const prior = priorLists()
  await f.events.list_data_overwrite(prior, true)
  const remote = syncFixture(f, 'playlists', prior)
  await remote.run()
  await f.events.list_create(0, [{ id: 'new-empty', name: 'new empty', locationUpdateTime: null }])
  assert.equal(f.values.has('song_new-empty'), false)
  await f.events.list_music_clear(['love'])
  assert.equal(f.values.get('song_love'), '[]')
  await f.events.list_remove(['list-A'])
  assert.equal(f.values.has('song_list-A'), false)
  await remote.run()
  const data = JSON.parse(remote.state.body).data
  assert.deepEqual(data.loveList, [])
  assert.deepEqual(data.userList.map(x => [x.id, x.list]), [['new-empty', []]])
  assert.equal(remote.state.puts, 1)
})

for (const scenario of ['corrupt index', 'missing index', 'wrong JSON shape', 'missing script']) {
  test('strict actual source sync protects remote against ' + scenario + ' after ordinary cache load', async () => {
    const f = sourceFixture(() => false)
    const scripts = Object.fromEntries(f.state.list.map(({id}) => [id, '/* fixture */\n// ' + id]))
    for (const [id, script] of Object.entries(scripts)) f.values.set(f.prefix + id, JSON.stringify(script))
    const remote = syncFixture(f, 'sources', { list: f.state.list, scripts })
    await remote.run()
    const before = remote.state.body
    if (scenario === 'corrupt index') f.values.set(f.prefix, 'invalid JSON')
    if (scenario === 'missing index') f.values.delete(f.prefix)
    if (scenario === 'wrong JSON shape') f.values.set(f.prefix, '""')
    if (scenario === 'missing script') f.values.delete(f.prefix + f.state.list[0].id)
    await f.data.getUserApiList()
    for (const mode of ['sync', 'upload', 'download']) await assert.rejects(remote.run(mode))
    assert.equal(remote.state.puts, 0)
    assert.equal(remote.state.body, before)
  })
}

test('strict actual source sync accepts intentionally emptied source index', async () => {
  const f = sourceFixture(() => false)
  const scripts = Object.fromEntries(f.state.list.map(({id}) => [id, '/* fixture */\n// ' + id]))
  for (const [id, script] of Object.entries(scripts)) f.values.set(f.prefix + id, JSON.stringify(script))
  const remote = syncFixture(f, 'sources', { list: f.state.list, scripts })
  await remote.run()
  await f.data.setUserApiList([])
  await remote.run()
  assert.deepEqual(JSON.parse(remote.state.body).data.list, [])
  assert.equal(remote.state.puts, 1)
})

test('startup source-field repair never writes a corrupt empty fallback from another list', async () => {
  const f = playlistFixture(() => false)
  const prior = { ...priorLists(), defaultList: [{ ...music('tx_repair'), source: 'wy' }] }
  await f.events.list_data_overwrite(prior, true)
  const remote = syncFixture(f, 'playlists', prior)
  await remote.run()
  const broken = '@___PART_A___["missing-part"]'
  f.values.set('song_love', broken)
  f.manager.allMusicList.clear()
  const { fixCorruptedSourceFields } = load('src/config/migrate.ts', {
    '@/utils': {}, '@/config/constant': f.settings, '@/plugins/storage': f.storage,
    '@/utils/listManage': f.manager, '@/utils/data': f.data,
  })
  await fixCorruptedSourceFields()
  assert.equal(JSON.parse(f.values.get('song_default'))[0].source, 'tx')
  assert.equal(f.values.get('song_love'), broken)
  await assert.rejects(remote.run())
  assert.equal(remote.state.puts, 0)
})

for (const corrupt of ['invalid JSON', undefined]) {
  test('adding a source after ordinary fallback cannot overwrite a damaged source index', async () => {
    const f = sourceFixture(() => false)
    if (corrupt === undefined) f.values.delete(f.prefix)
    else f.values.set(f.prefix, corrupt)
    assert.deepEqual(await f.data.getUserApiList(), [])
    await assert.rejects(f.data.addUserApi('/* fixture */\n// new'))
    assert.equal(f.values.get(f.prefix), corrupt)
    assert.equal(f.values.get(f.prefix + f.state.list[0].id), JSON.stringify(f.scripts[f.state.list[0].id]))
  })
}

test('a genuinely fresh source index can be missing, accepts a new source and syncs', async () => {
  const f = sourceFixture(() => false)
  for (const key of [...f.values.keys()]) if (key.startsWith(f.prefix)) f.values.delete(key)
  f.state.list = []
  assert.deepEqual(await f.data.getUserApiList(), [])
  const remote = syncFixture(f, 'sources', { list: [], scripts: {} })
  await remote.run()
  const newSource = await f.data.addUserApi('/* fixture */\n// new')
  await remote.run()
  assert.deepEqual(JSON.parse(remote.state.body).data.list.map(x => x.id), [newSource.id])
  assert.equal(remote.state.puts, 1)
})

test('a local-only source without a script does not block shared LX synchronization', async () => {
  const f = sourceFixture(() => false)
  const scripts = Object.fromEntries(f.state.list.map(({id}) => [id, '/* fixture */\n// ' + id]))
  for (const [id, script] of Object.entries(scripts)) f.values.set(f.prefix + id, JSON.stringify(script))
  const remote = syncFixture(f, 'sources', { list: f.state.list, scripts })
  f.state.list = [...f.state.list, { id: 'private', name: 'private', type: 'musicfree' }]
  await f.data.setUserApiList(f.state.list)
  await remote.run()
  assert.equal(remote.state.puts, 0)
  assert.equal(JSON.parse(f.values.get(f.prefix)).at(-1).id, 'private')
})

for (const missing of [false, true]) {
  test('a favorite after an ordinary damaged song read does not launder corruption into a valid list', async () => {
    const f = playlistFixture(() => false)
    const prior = priorLists()
    await f.events.list_data_overwrite(prior, true)
    const remote = syncFixture(f, 'playlists', prior)
    await remote.run()
    if (missing) f.values.delete('song_love')
    else f.values.set('song_love', '@___PART_A___["missing-chunk"]')
    f.manager.allMusicList.clear()
    assert.deepEqual(await f.manager.getListMusics('love'), [])
    await assert.rejects(f.events.list_music_add('love', [music('NEW')], 'bottom'))
    await assert.rejects(remote.run())
    assert.equal(remote.state.puts, 0)
    assert.deepEqual(JSON.parse(remote.state.body).data.loveList, prior.loveList)
  })
}

for (const missing of [false, true]) {
  test('creating a new playlist after an ordinary damaged directory read cannot overwrite the directory', async () => {
    const f = playlistFixture(() => false)
    const prior = priorLists()
    await f.events.list_data_overwrite(prior, true)
    const remote = syncFixture(f, 'playlists', prior)
    await remote.run()
    if (missing) f.values.delete('lists_')
    else f.values.set('lists_', 'invalid JSON')
    assert.deepEqual(await f.manager.getUserLists(), [])
    await assert.rejects(f.events.list_create(0, [{ id: 'NEW', name: 'new', locationUpdateTime: null }]))
    await assert.rejects(remote.run())
    assert.equal(remote.state.puts, 0)
    assert.deepEqual(JSON.parse(remote.state.body).data.userList, prior.userList)
  })
}

test('moving into a damaged list rejects before changing the valid source list', async () => {
  const f = playlistFixture(() => false)
  const prior = priorLists()
  await f.events.list_data_overwrite(prior, true)
  f.values.set('song_list-A', 'invalid JSON')
  f.manager.allMusicList.delete('list-A')
  await assert.rejects(f.events.list_music_move('love', 'list-A', prior.loveList, 'bottom'))
  assert.deepEqual(await f.manager.getListMusics('love'), prior.loveList)
  assert.deepEqual(JSON.parse(f.values.get('song_love')), prior.loveList)
})

test('a source edit after the entire previously synced source registry disappears cannot launder the lost keys', async () => {
  const f = sourceFixture(() => false)
  const scripts = Object.fromEntries(f.state.list.map(({id}) => [id, '/* fixture */\n// ' + id]))
  for (const [id, script] of Object.entries(scripts)) f.values.set(f.prefix + id, JSON.stringify(script))
  const remote = syncFixture(f, 'sources', { list: f.state.list, scripts })
  await remote.run()
  for (const key of [...f.values.keys()]) if (key.startsWith(f.prefix)) f.values.delete(key)
  assert.deepEqual(await f.data.getUserApiList(), [])
  await assert.rejects(f.data.addUserApi('/* fixture */\n// new'), /本地音源目录缺失/)
  await assert.rejects(remote.run())
  assert.equal(remote.state.puts, 0)
})

test('a linked platform playlist delta cannot turn a damaged local replica into a partial valid list', async () => {
  const f = playlistFixture(() => false)
  const prior = priorLists()
  prior.userList[0].source = 'tx'
  prior.userList[0].sourceListId = '12'
  await f.events.list_data_overwrite(prior, true)
  const remote = syncFixture(f, 'playlists', prior)
  await remote.run()
  f.values.set('song_list-A', 'invalid JSON')
  f.manager.allMusicList.delete('list-A')
  assert.deepEqual(await f.manager.getListMusics('list-A'), [])
  const trackChanges = load('src/core/playlistTrackChanges.ts', {
    './songlist': { markPlaylistDetailStale() {} }, './syncSourceList': { getSourceListIdentity: (_source,id) => id },
    '@/store/user/state': { kg_subscribed_playlists: [] }, '@/utils/musicSdk/tx/qqTrackIdentity': { getQQLikedSongKey: song => song.id },
  })
  const handlers = new Map()
  global.state_event = { on() {} }
  global.app_event.on = (key, cb) => handlers.set(key, cb)
  const failures = []
  const init = load('src/core/init/common.ts', {
    '@/store/player/state': { musicInfo: { pic: '' } }, '@/components/common/ImageBackground': {}, '@/core/common': {},
    '@/utils/nativeModules/utils': { setImmersiveFullscreen() {}, setSystemBarsVisibility() {} },
    '@/core/platformPlaylists': { initPlatformUserData() {} }, '@/store/list/state': { userList: f.manager.userLists },
    '@/core/playlistTrackChanges': trackChanges,
    '@/core/platformPlaylistSession': { capturePlaylistAccount: source => source, isCurrentPlaylistAccount: () => true },
    '@/utils/log': { log: { error: err => failures.push(err) } }, '@/utils/nativeModules/musicRecognition': {},
  }).default
  await init({})
  handlers.get('playlist_updated')({ source: 'tx', listId: '12', added: [music('NEW')] })
  await new Promise(setImmediate)
  assert.equal(failures.length, 1)
  assert.equal(f.values.get('song_list-A'), 'invalid JSON')
  await assert.rejects(remote.run())
  assert.equal(remote.state.puts, 0)
  assert.deepEqual(JSON.parse(remote.state.body).data.userList, prior.userList)
})


test('100 local favorites preserve persistent songs and native LX events without unused operation-log writes', async () => {
  const f = playlistFixture(() => false)
  global.list_event = f.events
  const sent = []
  const native = load('src/plugins/sync/listEvent.ts', {
    '@/config/constant': f.settings, '@/core/list': {}, '@/utils/listManage': f.manager,
  })
  const unregister = native.registerListActionEvent(action => { sent.push(action) })
  try {
    for (let i = 0; i < 100; i++) {
      await f.events.list_music_add('love', [{ id: 'song-' + i, name: 'Song ' + i }], 'bottom')
    }
    await new Promise(setImmediate)
    assert.equal(f.revision(), 100)
    assert.equal(sent.length, 100)
    assert(sent.every((action, index) => action.action === 'list_music_add' && action.data.musicInfos[0].id === 'song-' + index))
    assert.equal(f.writes.filter(({ key }) => key === 'song_love').length, 100)
    assert.equal(f.writes.filter(({ key }) => key.includes('op_queue_v2')).length, 0)
    f.manager.allMusicList.clear()
    assert.equal((await f.manager.getListMusics('love')).length, 100)
    await f.events.list_music_add('love', [{ id: 'remote-song', name: 'Remote' }], 'bottom', true)
    await new Promise(setImmediate)
    assert.equal(f.revision(), 100)
    assert.equal(sent.length, 100)
    assert.equal((await f.manager.getListMusics('love')).length, 101)
  } finally {
    unregister()
  }
})
