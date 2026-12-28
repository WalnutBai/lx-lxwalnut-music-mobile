import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const root = fileURLToPath(new URL('../../src/core/sync/', import.meta.url))
const song = id => ({ id, name: id, singer: 'Fixture', source: 'tx', meta: { songId: id } })
const empty = () => ({ defaultList: [], loveList: [], userList: [], tempList: [] })
const encode = data => JSON.stringify({ version: '2', lastModified: 1, data })
const target = { key: 'fixture-target', path: '/fixture/playlists.json' }
const legacy = { key: 'fixture-old', path: '/fixture/lists.json' }

function fixture() {
  const state = { local: empty(), remote: undefined, legacy: undefined, revision: 0, puts: 0, restores: 0, gets: [], beforeWrite: undefined, fullBackup: undefined, fullReads: 0 }
  const storage = new Map()
  const crypto = require('crypto-js')
  state.songHashes = 0
  const modules = new Map()
  const mocks = {
    '@/core/webdavMusic/logger': { webDAVSyncLog: { info() {}, warn() {}, error() {} } },
    'crypto-js': { SHA256(input) {
      if (input.startsWith('{"id":') && input.includes('"meta":')) state.songHashes++
      return crypto.SHA256(input)
    } },
    '@/plugins/storage': {
      StorageCorruptionError: class extends Error {},
      getData: async key => storage.has(key) ? structuredClone(storage.get(key)) : null,
      saveData: async (key, value) => { state.saves = (state.saves ?? 0) + 1; storage.set(key, structuredClone(value)) },
    },
    '@/utils/webdav': {
      readSharedFile: async (path, options) => {
        state.gets.push([path, options?.refresh])
        const body = path === target.path ? state.remote : state.legacy
        return body === undefined ? { kind: 'missing' } : { kind: 'present', body, etag: 'v1' }
      },
      writeSharedFile: async (_path, body, _version, isCurrent) => {
        if (!await isCurrent()) return { kind: 'precondition_failed' }
        state.puts++
        if (await state.beforeWrite?.(body) === '412') return { kind: 'precondition_failed' }
        state.remote = body
        return { kind: 'written', current: { kind: 'present', body } }
      },
    },
    '@/config/constant': { LIST_IDS: { DEFAULT: 'default', LOVE: 'love', TEMP: 'temp' } },
    '@/utils/data': {
      async getStoredUserLists() { return state.local.userList.map(({ list, ...info }) => info) },
      async getStoredListMusics(id) {
      state.reads = (state.reads ?? 0) + 1
      if (id === 'default') return state.local.defaultList
      if (id === 'love') return state.local.loveList
      if (id === 'temp') return state.local.tempList
      return state.local.userList.find(item => item.id === id)?.list ?? []
    } },
  }
  const mockGlobal = { list_event: {
    readWebDAVLists: read => read(),
    async repairWebDAVListMusics(prepare, current) {
      const { data, repairs } = await prepare()
      assert.ok(current())
      if (repairs.length) state.local = structuredClone(data)
      return { data, repaired: !!repairs.length }
    },
    async applyWebDAVLists(prepare) {
      const data = await prepare()
      if (!data) return false
      state.restores++
      state.local = structuredClone(data.incoming)
      state.afterApply?.()
      return true
    },
  } }
  function load(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id]
    if (!id.startsWith('./')) throw new Error(`Unexpected dependency ${id}`)
    if (modules.has(id)) return modules.get(id)
    const source = readFileSync(join(root, id + '.ts'), 'utf8')
    const code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const exports = {}
    modules.set(id, exports)
    new Function('require', 'exports', 'global', code)(load, exports, mockGlobal)
    return exports
  }
  const api = load('./webdavPlaylistSync')
  const run = (mode = 'sync', choices = {}) => api.syncSharedPlaylists({
    target, legacy, mode, choices, isCurrent: () => true, getRevision: () => state.revision,
    readLegacyBackup: async () => { state.fullReads++; return state.fullBackup },
  })
  return { state, run, storage }
}

test('mobile playlist orchestration merges shared songs and keeps cloud extras, temp and local private lists', async () => {
  const { state, run } = fixture()
  const base = { ...empty(), tempList: [song('cloud-temp')] }
  state.local.tempList = [song('local-temp')]
  state.local.userList = [{ id: 'userlist_tx_sync_private', name: 'Local only', list: [song('private')] }]
  state.remote = JSON.stringify({ version: '2', lastModified: 1, extension: 5,
    data: { ...base, extension: 6 }, playStats: ['s'], downloadTasks: ['d'] })
  await run()
  assert.equal(state.puts, 0)
  state.local.defaultList = [song('A')]
  state.remote = JSON.stringify({ ...JSON.parse(state.remote), data: { ...JSON.parse(state.remote).data, defaultList: [song('B')] } })
  await run()
  const cloud = JSON.parse(state.remote)
  assert.deepEqual(cloud.data.defaultList.map(x => x.id), ['B', 'A'])
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['B', 'A'])
  assert.deepEqual(cloud.data.tempList.map(x => x.id), ['cloud-temp'])
  assert.deepEqual(state.local.tempList.map(x => x.id), ['local-temp'])
  assert.deepEqual(state.local.userList.map(x => x.id), ['userlist_tx_sync_private'])
  assert.deepEqual(cloud.playStats, ['s'])
  assert.deepEqual(cloud.downloadTasks, ['d'])
  assert.equal(cloud.extension, 5)
  assert.equal(cloud.data.extension, 6)
  await run()
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 1)
})

test('upload in flight and local removal recover without resurrecting the removed track', async () => {
  const { state, run } = fixture()
  state.remote = encode(empty())
  await run()
  state.local.defaultList = [song('A')]
  state.remote = encode({ ...empty(), defaultList: [song('B')] })
  state.beforeWrite = () => {
    state.local.defaultList = []
    state.revision++
  }
  await assert.rejects(run(), /云端已更新/)
  assert.deepEqual(state.local.defaultList, [])
  state.beforeWrite = undefined
  await run()
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['B'])
  assert.deepEqual(JSON.parse(state.remote).data.defaultList.map(x => x.id), ['B'])
})

test('first-use mismatch is a conflict; stale visible choices cannot overwrite a changed remote', async () => {
  const { state, run } = fixture()
  state.local.defaultList = [song('A')]
  state.remote = encode({ ...empty(), defaultList: [song('B')] })
  assert.equal((await run())[0].id, 'lists:initial:default')
  state.remote = encode({ ...empty(), defaultList: [song('C')] })
  await assert.rejects(run('resolve', { 'lists:initial:default': 'local' }), /歌单已变化/)
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 0)
  await run('resolve', { 'lists:initial:default': 'remote' })
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['C'])
})

test('412 re-reads without replaying, and a migrated target never fetches the stale alias', async () => {
  const { state, run } = fixture()
  state.legacy = encode(empty())
  await run()
  assert.equal(state.puts, 1)
  state.local.defaultList = [song('A')]
  state.beforeWrite = () => {
    state.remote = encode({ ...empty(), defaultList: [song('B')] })
    return '412'
  }
  await assert.rejects(run(), /云端歌单已变化/)
  assert.equal(state.puts, 2)
  assert.equal(state.gets.filter(([path]) => path === legacy.path).length, 0)
  assert.deepEqual(state.gets.at(-1), [target.path, true])
  state.remote = undefined
  assert.equal((await run())[0].remoteMissing, true)
  assert.equal(state.gets.filter(([path]) => path === legacy.path).length, 0)
})

test('old lists.json and backup.json are never read; normal missing behavior is unchanged', async () => {
  const { state, run } = fixture()
  state.legacy = encode({ ...empty(), defaultList: [song('old-alias')] })
  state.fullBackup = { lists: { ...empty(), defaultList: [song('old-backup')] } }
  await assert.rejects(run('download'),/云端未找到歌单备份/)
  assert.equal(state.puts, 0)
  assert.deepEqual(state.local.defaultList,[])
  await run()
  assert.deepEqual(JSON.parse(state.remote).data.defaultList,[])
  assert.equal(state.fullReads,0)
  assert.equal(state.gets.filter(([path])=>path===legacy.path).length,0)
  state.remote=undefined
  assert.equal((await run())[0].remoteMissing,true)
  assert.equal(state.fullReads,0)
})

test('unknown late PUT retains recovery receipt after local deletion and failed readback', async () => {
  const { state, run } = fixture()
  state.remote = encode(empty())
  await run()
  state.local.defaultList = [song('A')]
  state.remote = encode({ ...empty(), defaultList: [song('B')] })
  state.beforeWrite = body => {
    state.local.defaultList = []
    state.revision++
    // First request completed remotely even though client could not confirm it after retry 412.
    state.remote = body
    throw new Error('uncertain write')
  }
  await assert.rejects(run(), /uncertain write/)
  state.beforeWrite = undefined
  await run()
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['B'])
  assert.deepEqual(JSON.parse(state.remote).data.defaultList.map(x => x.id), ['B'])
})

test('unchanged synchronized playlist reads once and saves no record, but missing base is repaired', async () => {
  const { state, run, storage } = fixture()
  state.local.defaultList = [song('A')]
  state.remote = encode(state.local)
  await run()
  state.reads = state.saves = 0
  await run()
  assert.equal(state.reads, 3)
  assert.equal(state.saves, 0)
  const [key, record] = [...storage.entries()][0]
  delete record.base
  storage.set(key, record)
  await run()
  assert.equal(state.saves, 1)
  assert.ok(storage.get(key).base)
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 0)
})

test('reuse playlist snapshots during merge and skip song hashes when unchanged', async () => {
  const { state, run } = fixture()
  const tracks = Array.from({ length: 100 }, (_, i) => song(String(i)))
  state.local.defaultList = tracks.slice()
  state.remote = encode(state.local)
  await run()
  state.songHashes = 0
  await run()
  assert.equal(state.songHashes, 0)
  state.local.defaultList.push(song('A'))
  state.remote = encode({ ...empty(), defaultList: [...tracks, song('B')] })
  await run()
  assert.equal(state.songHashes, 101 + 101 + 102)
  assert.equal(state.local.defaultList.length, 102)
  state.songHashes = 0
  await run()
  assert.equal(state.songHashes, 0)
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 1)
})

test('an edit during upload still prevents restore even without a revision event', async () => {
  const { state, run } = fixture()
  state.remote = encode(empty())
  await run()
  state.local.defaultList = [song('A')]
  state.remote = encode({ ...empty(), defaultList: [song('B')] })
  state.beforeWrite = () => { state.local.defaultList[0].name = 'edited' }
  await assert.rejects(run(), /歌单已变化/)
  assert.equal(state.local.defaultList[0].name, 'edited')
  assert.equal(state.restores, 0)
})

test('metadata key order does not cause repeated baseline writes or hashing', async () => {
  const { state, run } = fixture()
  state.local.defaultList = [{ ...song('A'), meta: { songId: 'A', albumName: 'demo' } }]
  state.remote = encode({ ...empty(), defaultList: [{ ...song('A'), meta: { albumName: 'demo', songId: 'A' } }] })
  await run()
  const saves = state.saves
  state.songHashes = 0
  await run()
  assert.equal(state.saves, saves)
  assert.equal(state.songHashes, 0)
})

test('whole playlist conflicts count试听, 收藏 and self-created separately; omit temporary and platform-linked lists', async () => {
  const { state, run } = fixture()
  state.local.defaultList = [song('trial')]
  state.local.loveList = Array.from({ length: 26 }, (_, i) => song('fav' + i))
  state.local.tempList = [song('queued')]
  state.local.userList = [{ id: 'userlist_tx_sync_cloud', name: 'Cloud', list: [song('private')] }]
  state.remote = encode(structuredClone(state.local))
  await run()
  state.remote = undefined
  const [row] = await run()
  assert.equal(row.id, 'lists')
  assert.deepEqual(row.local, { kind: 'playlists', defaultCount: 1, loveCount: 26, userListCount: 0, userTrackCount: 0 })
  assert.equal(row.remoteMissing, true)
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 0)
})


test('initial conflict allows independent complete selections, includes unilateral lists, and preserves private and temp data', async () => {
  const { state, run } = fixture()
  const list = (id, list) => ({ id, name: id, list: list.map(song), locationUpdateTime: null })
  state.local = { ...empty(), defaultList: [song('local-trial')], loveList: [song('local-love')],
    userList: [list('same', ['same']), list('left', ['A']), list('both', ['old']), list('userlist_tx_sync_private', ['private'])],
    tempList: [song('queued')] }
  state.remote = encode({ ...empty(), defaultList: [song('remote-trial')], loveList: [song('remote-love')],
    userList: [list('same', ['same']), list('right', ['B']), list('both', ['new']), list('userlist_wy_sync_private', ['remote-private'])],
    tempList: [song('remote-queued')] })
  const rows = await run()
  assert.equal(rows.length, 5)
  assert(rows.every(row => row.group === 'lists'))
  assert(!rows.some(row => row.title === 'same' || row.title.includes('private')))
  assert(rows.every(row => row.local !== row.remote))
  const choose = Object.fromEntries(rows.map(row => [row.id, ['lists:initial:default', 'left'].includes(row.id) || row.title === 'left' ? 'local' : 'remote']))
  const unresolved = rows.find(row => row.playlistUnit === 'user:both')
  const partial = { ...choose }; delete partial[unresolved.id]
  const left = await run('resolve', partial)
  assert.deepEqual(left.map(row => row.id), [unresolved.id])
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 1)
  const localBefore = state.local.userList.find(x => x.id === 'both')
  const cloudBefore = JSON.parse(state.remote).data.userList.find(x => x.id === 'both')
  // The outstanding unit is still a first-use decision, not a new creation.
  assert.deepEqual(localBefore.list.map(x => x.id), ['old'])
  assert.deepEqual(cloudBefore.list.map(x => x.id), ['new'])
  assert.deepEqual((await run()).map(row => row.id), [unresolved.id])
  await run('resolve', { [unresolved.id]: choose[unresolved.id] })
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 2)
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['local-trial'])
  assert.deepEqual(state.local.loveList.map(x => x.id), ['remote-love'])
  assert.deepEqual(state.local.userList.filter(x => !x.id.includes('_sync_')).map(x => x.id).sort(), ['both', 'left', 'right', 'same'])
  assert.deepEqual(state.local.userList.find(x => x.id === 'both').list.map(x => x.id), ['new'])
  assert.deepEqual(state.local.tempList.map(x => x.id), ['queued'])
  assert(state.local.userList.some(x => x.id === 'userlist_tx_sync_private'))
  assert.deepEqual((await run()), [])
  assert.equal(state.puts, 1)
})

test('initial directory order chooses a common order, unilateral missing side is a deliberate removal', async () => {
  const { state, run } = fixture()
  const list = id => ({ id, name: id, list: [song(id)], locationUpdateTime: null })
  state.local.userList = ['a', 'local-only', 'b', 'c'].map(list)
  state.remote = encode({ ...empty(), userList: ['c', 'b', 'remote-only', 'a'].map(list) })
  const rows = await run()
  assert.equal(rows.length, 2)
  assert(rows.every(row => row.playlistUnit !== 'directory'))
  const choose = Object.fromEntries(rows.map(row => [row.id, row.title === 'remote-only' ? 'local' : 'remote']))
  const [order] = await run('resolve', choose)
  assert.equal(order.playlistUnit, 'directory')
  assert.deepEqual(state.local.userList.map(x => x.id), ['a', 'b', 'c'])
  assert.deepEqual(JSON.parse(state.remote).data.userList.map(x => x.id), ['c', 'b', 'a'])
  await run('resolve', { [order.id]: 'remote' })
  assert.deepEqual(state.local.userList.map(x => x.id), ['c', 'b', 'a'])
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 2)
  assert.deepEqual(JSON.parse(state.remote).data.userList.map(x => x.id), ['c', 'b', 'a'])
})


const namedList = (id, tracks, fields = {}) => ({ id, name: id, list: tracks.map(x => typeof x === 'string' ? song(x) : x), locationUpdateTime: null, ...fields })
const fromCloud = state => JSON.parse(state.remote).data
const getList = (data, id) => data.userList.find(list => list.id === id)

test('a whole selected playlist commits while another playlist with incomplete name and source choices stays untouched', async () => {
  const { state, run } = fixture()
  state.local.userList = [namedList('a', ['X'], { source: 'wy', sourceListId: 'base' }), namedList('b', ['Y']), namedList('c', ['Z'])]
  state.remote = encode(state.local)
  await run()
  state.local.userList = [namedList('a', ['X', 'L'], { name: 'a-left', source: 'tx', sourceListId: 'left' }),
    namedList('b', ['Y'], { name: 'b-left' }), namedList('c', ['Z', 'C-left'])]
  state.remote = encode({ ...empty(), userList: [
    namedList('a', ['X', 'R'], { name: 'a-right', source: 'kg', sourceListId: 'right' }),
    namedList('b', ['Y'], { name: 'b-right' }), namedList('c', ['Z', 'C-right'])] })
  const leftA = structuredClone(getList(state.local, 'a'))
  const rightA = structuredClone(getList(fromCloud(state), 'a'))
  let rows = await run()
  assert.equal(rows.length, 3)
  assert.deepEqual([...new Set(rows.map(row => row.playlistUnit))], ['user:a', 'user:b'])
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 1)
  assert.deepEqual(getList(state.local, 'c').list.map(x => x.id), ['Z', 'C-right', 'C-left'])
  assert.deepEqual(getList(fromCloud(state), 'c').list.map(x => x.id), ['Z', 'C-right', 'C-left'])
  const a = rows.filter(row => row.playlistUnit === 'user:a')
  const b = rows.find(row => row.playlistUnit === 'user:b')
  rows = await run('resolve', { [a[0].id]: 'remote', [b.id]: 'local' })
  assert.equal(rows.length, 2)
  assert(rows.every(row => row.playlistUnit === 'user:a'))
  assert.deepEqual(getList(state.local, 'a'), leftA)
  assert.deepEqual(getList(fromCloud(state), 'a'), rightA)
  assert.equal(getList(fromCloud(state), 'b').name, 'b-left')
  assert.equal(state.puts, 2)
  assert.equal(state.restores, 1)
  await assert.rejects(run('resolve', { [a[0].id]: 'remote' }), /歌单已变化/)
  rows = await run()
  assert.equal(rows.length, 2)
  await run('resolve', { [a[0].id]: 'remote', [a[1].id]: 'local' })
  assert.equal(getList(state.local, 'a').name, 'a-right')
  assert.equal(getList(state.local, 'a').sourceListId, 'left')
  assert.deepEqual(getList(state.local, 'a').list.map(x => x.id), ['X', 'R', 'L'])
  assert.deepEqual(fromCloud(state).userList, JSON.parse(JSON.stringify(state.local.userList)))
  assert.deepEqual(await run(), [])
})

test('partial backup uploads once, preserves a deletion made during the PUT and keeps the outstanding playlist conflict after recovery', async () => {
  const { state, run, storage } = fixture()
  state.local.userList = [namedList('a', ['X']), namedList('b', ['Y'])]
  state.remote = encode(state.local)
  await run()
  state.local.userList = [namedList('a', ['X'], { name: 'left-A' }), namedList('b', ['Y', 'L'])]
  state.remote = encode({ ...empty(), userList: [namedList('a', ['X'], { name: 'right-A' }), namedList('b', ['Y', 'R'])] })
  state.beforeWrite = () => {
    getList(state.local, 'b').list = []
    state.revision++
  }
  await assert.rejects(run(), /云端已更新/)
  assert.equal(state.puts, 1)
  assert.equal(state.restores, 0)
  const record = [...storage.values()][0]
  assert(record.pending.partial)
  assert.equal(getList(fromCloud(state), 'a').name, 'right-A')
  state.beforeWrite = undefined
  const rows = await run()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].playlistUnit, 'user:a')
  assert.equal(getList(state.local, 'a').name, 'left-A')
  assert.equal(getList(fromCloud(state), 'a').name, 'right-A')
  assert.deepEqual(getList(state.local, 'b').list.map(x => x.id), ['R'])
  assert.deepEqual(getList(fromCloud(state), 'b').list.map(x => x.id), ['R'])
  assert.deepEqual((await run()).map(x => x.id), rows.map(x => x.id))
  await run('resolve', { [rows[0].id]: 'remote' })
  assert.equal(getList(state.local, 'a').name, 'right-A')
})

test('an outstanding delete-vs-edit does not overwrite either side directory or unrelated playlist contents', async () => {
  const { state, run } = fixture()
  const [a,b,c,d] = ['a','b','c','d'].map(id => namedList(id, [id]))
  state.local.userList = [a,b,c,d]
  state.remote = encode(state.local)
  await run()
  state.local.userList = [c,b, namedList('d', ['d', 'new-local'])]
  state.remote = encode({ ...empty(), userList: [namedList('a', ['a','edit']), d,c,b] })
  let rows = await run()
  assert.deepEqual(rows.map(x => x.playlistUnit), ['user:a'])
  assert.deepEqual(state.local.userList.map(x => x.id), ['c','b','d'])
  assert.deepEqual(fromCloud(state).userList.map(x => x.id), ['a','d','c','b'])
  assert.deepEqual(getList(fromCloud(state), 'd').list.map(x => x.id), ['d','new-local'])
  rows = await run('resolve', { [rows[0].id]: 'local' })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].playlistUnit, 'directory')
  assert.deepEqual(fromCloud(state).userList.map(x => x.id), ['d','c','b'])
  await run('resolve', { [rows[0].id]: 'remote' })
  assert.deepEqual(state.local.userList.map(x => x.id), ['d','c','b'])
  assert.deepEqual(await run(), [])
})

test('partial conflict with a restore-only plan never writes the cloud or accepts the still-unresolved unit', async () => {
  const { state, run } = fixture()
  state.local.userList = [namedList('a', ['X']), namedList('b', ['Y'])]
  state.remote = encode(state.local)
  await run()
  getList(state.local, 'a').name = 'local'
  state.remote = encode({ ...empty(), userList: [namedList('a', ['X'], { name: 'remote' }), namedList('b', ['Y','R'])] })
  const rows = await run()
  assert.equal(rows.length, 1)
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 1)
  assert.equal(getList(state.local, 'a').name, 'local')
  assert.equal(getList(fromCloud(state), 'a').name, 'remote')
  assert.deepEqual(getList(state.local, 'b').list.map(x => x.id), ['Y','R'])
  assert.deepEqual((await run()).map(x => x.id), rows.map(x => x.id))
})

test('a confirmed partial write followed by edits on both devices replays only settled units; outstanding local tracks may be gone', async () => {
  const { state, run } = fixture()
  state.local.userList = [namedList('a', ['X']), namedList('b', ['Y'])]
  state.remote = encode(state.local)
  await run()
  state.local.userList = [namedList('a', ['X','local-only'], { name: 'left' }), namedList('b', ['Y','L'])]
  state.remote = encode({ ...empty(), userList: [namedList('a', ['X','right-only'], { name: 'right' }), namedList('b', ['Y','R'])] })
  state.beforeWrite = () => {
    getList(state.local,'a').list = [song('X')]
    getList(state.local,'b').list = []
    state.revision++
  }
  await assert.rejects(run(), /云端已更新/)
  state.beforeWrite = undefined
  const cloud = fromCloud(state)
  getList(cloud,'b').list.push(song('C'))
  state.remote = encode(cloud)
  const rows = await run()
  assert.deepEqual(rows.map(x => x.playlistUnit), ['user:a'])
  assert.equal(getList(state.local,'a').name,'left')
  assert.deepEqual(getList(state.local,'a').list.map(x=>x.id), ['X'])
  assert.deepEqual(getList(fromCloud(state),'a').list.map(x=>x.id), ['X','right-only'])
  assert.deepEqual(getList(state.local,'b').list.map(x=>x.id), ['R','C'])
  assert.deepEqual(getList(fromCloud(state),'b').list.map(x=>x.id), ['R','C'])
})

test('a deletion after partial local restore is not resurrected; persisted apply marker retains outstanding ancestors', async () => {
  const { state, run, storage } = fixture()
  state.local.userList = [namedList('a',['X']),namedList('b',['Y'])]
  state.remote=encode(state.local)
  await run()
  state.local.userList=[namedList('a',['X'],{name:'left'}),namedList('b',['Y','L'])]
  state.remote=encode({...empty(),userList:[namedList('a',['X'],{name:'right'}),namedList('b',['Y','R'])]})
  state.afterApply=()=>{
    getList(state.local,'b').list=getList(state.local,'b').list.filter(x=>x.id!=='R')
    state.revision++
  }
  await assert.rejects(run(), /歌单已恢复/)
  assert([...storage.values()][0].applied)
  state.afterApply=undefined
  const rows=await run()
  assert.deepEqual(rows.map(x=>x.playlistUnit),['user:a'])
  assert.deepEqual(getList(state.local,'b').list.map(x=>x.id),['Y','L'])
  assert.deepEqual(getList(fromCloud(state),'b').list.map(x=>x.id),['Y','L'])
  assert.equal(getList(state.local,'a').name,'left')
  assert.equal(getList(fromCloud(state),'a').name,'right')
})

test('a 412 during scoped resolution refreshes choices and never applies an old remote decision', async () => {
  const { state, run }=fixture()
  state.local.userList=[namedList('a',['X']),namedList('b',['Y'])]
  state.remote=encode(state.local)
  await run()
  state.local.userList=[namedList('a',['X'],{name:'a-local'}),namedList('b',['Y'],{name:'b-local'})]
  state.remote=encode({...empty(),userList:[namedList('a',['X'],{name:'a-cloud'}),namedList('b',['Y'],{name:'b-cloud'})]})
  const rows=await run()
  const b=rows.find(x=>x.playlistUnit==='user:b')
  state.beforeWrite=()=>{
    const remote=fromCloud(state)
    getList(remote,'b').name='b-new'
    state.remote=encode(remote)
    return '412'
  }
  await assert.rejects(run('resolve',{[b.id]:'local'}),/云端歌单已变化/)
  assert.equal(state.restores,0)
  assert.equal(getList(state.local,'a').name,'a-local')
  assert.equal(getList(fromCloud(state),'a').name,'a-cloud')
  assert.equal(getList(fromCloud(state),'b').name,'b-new')
  state.beforeWrite=undefined
  const fresh=await run()
  assert.deepEqual(fresh.map(x=>x.playlistUnit),['user:a','user:b'])
  assert.equal(fresh.find(x=>x.id===b.id).remote,'b-new')
})

const partialDamageFixture = async () => {
  const f = fixture()
  const { state, run } = f
  state.local = { ...empty(), defaultList: [song('A')], loveList: [song('old')] }
  state.remote = encode(state.local)
  await run()
  state.local.defaultList.push(song('L'))
  state.local.loveList[0].name = 'local'
  state.remote = encode({ ...empty(), defaultList: [song('A'), song('R')], loveList: [{ ...song('old'), name: 'remote' }] })
  const rows = await run()
  assert.deepEqual(rows.map(row => row.playlistUnit), ['love'])
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['A', 'R', 'L'])
  return { ...f, rows }
}

test('a completed audition list is reparable locally despite a separate outstanding favorites decision', async () => {
  const { state, run, rows } = await partialDamageFixture()
  state.local.defaultList = null
  const remaining = await run()
  assert.deepEqual(remaining.map(row => row.id), rows.map(row => row.id))
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['A','R','L'])
  assert.equal(state.local.loveList[0].name, 'local')
  assert.equal(fromCloud(state).loveList[0].name, 'remote')
  assert.equal(state.puts, 1)
})

test('the valid cloud peer can repair completed local damage during explicit full download; outstanding unit follows the chosen side', async () => {
  const { state, run } = await partialDamageFixture()
  state.local.defaultList = null
  assert.deepEqual(await run('download'), [])
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['A','R','L'])
  assert.equal(state.local.loveList[0].name, 'remote')
  assert.equal(state.puts, 1)
})

test('a completed audition list is reparable in the cloud without overwriting a separate unresolved favorites list', async () => {
  const { state, run, rows } = await partialDamageFixture()
  const damaged = fromCloud(state)
  damaged.defaultList = null
  state.remote = encode(damaged)
  const remaining = await run()
  assert.deepEqual(remaining.map(row => row.id), rows.map(row => row.id))
  assert.equal(state.puts, 2, 'only one conditional repair PUT')
  assert.deepEqual(fromCloud(state).defaultList.map(x => x.id), ['A','R','L'])
  assert.equal(state.local.loveList[0].name, 'local')
  assert.equal(fromCloud(state).loveList[0].name, 'remote')
})

test('unresolved units are not silently repaired across either side; explicit cloud download remains possible', async () => {
  {
    const { state, run } = await partialDamageFixture()
    state.local.loveList = null
    await assert.rejects(run(), /本地歌单歌曲数据无效或缺失/)
    assert.equal(state.local.loveList, null)
    assert.equal(fromCloud(state).loveList[0].name, 'remote')
    assert.equal(state.puts, 1)
    assert.deepEqual(await run('download'), [])
    assert.equal(state.local.loveList[0].name, 'remote')
  }
  {
    const { state, run } = await partialDamageFixture()
    const damaged = fromCloud(state)
    damaged.loveList = null
    state.remote = encode(damaged)
    const before = state.remote
    await assert.rejects(run())
    assert.equal(state.remote, before)
    assert.equal(state.puts, 1)
    assert.equal(state.local.loveList[0].name, 'local')
  }
})
