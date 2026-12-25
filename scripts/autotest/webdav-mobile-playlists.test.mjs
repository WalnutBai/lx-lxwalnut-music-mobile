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
    'crypto-js': { SHA256(input) {
      if (input.startsWith('{"id":') && input.includes('"meta":')) state.songHashes++
      return crypto.SHA256(input)
    } },
    '@/plugins/storage': {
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
    async applyWebDAVLists(prepare) {
      const data = await prepare()
      if (!data) return false
      state.restores++
      state.local = structuredClone(data.incoming)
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
  assert.equal((await run())[0].id, 'lists')
  state.remote = encode({ ...empty(), defaultList: [song('C')] })
  await assert.rejects(run('resolve', { lists: 'local' }), /歌单已变化/)
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 0)
  await run('resolve', { lists: 'remote' })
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
  assert.equal(state.gets.filter(([path]) => path === legacy.path).length, 1)
  assert.deepEqual(state.gets.at(-1), [target.path, true])
  state.remote = undefined
  assert.equal((await run())[0].remoteMissing, true)
  assert.equal(state.gets.filter(([path]) => path === legacy.path).length, 1)
})

test('only-old backup.json remains recoverable and is never read after migration', async () => {
  const { state, run } = fixture()
  state.fullBackup = { lists: { ...empty(), defaultList: [song('old')] }, settings: { 'fake.key': 1 } }
  await run('download')
  assert.equal(state.puts, 0)
  assert.deepEqual(state.local.defaultList.map(x => x.id), ['old'])
  await run()
  assert.deepEqual(JSON.parse(state.remote).data.defaultList.map(x => x.id), ['old'])
  assert.equal(state.fullReads, 2)
  state.remote = undefined
  assert.equal((await run())[0].remoteMissing, true)
  assert.equal(state.fullReads, 2)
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
  state.remote = encode({ ...empty(), userList: [{ id: 'made', name: 'Made', list: [song('a'), song('b')] }] })
  const [row] = await run()
  assert.equal(row.id, 'lists')
  assert.deepEqual(row.local, { kind: 'playlists', defaultCount: 1, loveCount: 26, userListCount: 0, userTrackCount: 0 })
  assert.deepEqual(row.remote, { kind: 'playlists', defaultCount: 0, loveCount: 0, userListCount: 1, userTrackCount: 2 })
  assert.equal(state.puts, 0)
  assert.equal(state.restores, 0)
})
