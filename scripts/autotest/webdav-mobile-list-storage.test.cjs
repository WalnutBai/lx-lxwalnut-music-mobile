const assert = require('node:assert/strict')
const fs = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const repo = resolve(process.env.LX02_PATH || process.cwd())
const ts = createRequire(resolve(repo, 'package.json'))('typescript')

function load(path, deps) {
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
      for (const [key, value] of entries) values.set(key, value)
    },
    multiRemove: async keys => { for (const key of keys) values.delete(key) },
  }
  const log = { warn() {}, error() {} }
  const storage = load('src/plugins/storage.ts', {
    '@react-native-async-storage/async-storage': disk, '@/utils/log': { log },
  })
  const data = load('src/utils/data.ts', {
    '@/plugins/storage': storage, '@/config/constant': settings, './userApiImport': {},
    'react-native': { AppState: { addEventListener() {} } }, './common': { throttle: fn => fn },
  })
  return { values, entered, release, storage, data, settings, log }
}

function playlistFixture(pauseRead, failWrite) {
  const f = fixture(pauseRead, failWrite)
  const manager = load('src/utils/listManage.ts', {
    '@/utils/data': { ...f.data, overwriteListPosition() {}, overwriteListUpdateInfo() {} },
    '@/utils/common': { arrPush: (dst, src) => dst.push(...src), arrUnshift: (dst, src) => dst.unshift(...src) },
    '@/config/constant': f.settings,
  })
  let revision = 0
  global.app_event = { webdavSyncChanged() { revision++ }, myListMusicUpdate() {} }
  const { createListEventHub } = load('src/event/listEvent.ts', {
    './Event': class { emit() {} }, '@/utils/data': f.data, '@/utils/listManage': manager,
    '@/config/constant': f.settings, '@/core/list': { setActiveList() {}, setUserList() {} },
    '@/store/list/state': { allList: [] }, '@/core/sync/opQueue': { logOperation: async () => {} },
  })
  return { ...f, manager, events: createListEventHub(), revision: () => revision }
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

function sourceFixture(pauseRead) {
  const f = fixture(pauseRead)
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
  const user = load('src/core/userApi.ts', {
    '@/store/userApi': { state, action: { setUserApiList: next => { state.list = next } } },
    '@/utils/data': f.data, '@/utils/userApiImport': {}, '@/utils/request': {},
    '@/utils/nativeModules/userApi': { destroyScript() {} }, '@/utils/log': { log: f.log },
    '@/utils/tools': { toast() {} }, '@/plugins/storage': f.storage, '@/config/constant': f.settings,
    '@/store/setting/state': { setting }, './common': { updateSetting() {} },
    './apiSourceReconcile': { planApiSourceReconcile: () => ({}) },
  })
  return { ...f, rows, scripts, user, state, prefix, revision: () => revision }
}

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
