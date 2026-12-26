import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'
import ts from 'typescript'

const source = new URL('../../src/core/sync/webdavPlaylistMerge.ts', import.meta.url)
const { outputText, diagnostics } = ts.transpileModule(readFileSync(source, 'utf8'), {
  fileName: source.pathname,
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
})
assert.deepEqual(diagnostics, [])
const exports = {}
runInThisContext(`(exports => {${outputText}\n})`)(exports)
const { buildPlaylistBase, mergePlaylists, playlistContentDigest, recoverPlaylistWrite, restorePlaylistBase } = exports
const fixtures = JSON.parse(readFileSync(new URL('fixtures/webdav-playlist-merge-cases.json', import.meta.url), 'utf8'))

const canonical = value => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}
const hash = value => createHash('sha256').update(canonical(value)).digest('hex')
const digest = value => playlistContentDigest(value, hash)
const snapshot = value => buildPlaylistBase(value, digest(value), digest(value), hash)
const song = id => ({ id: `wy_${id}`, name: id, singer: 'Fixture', source: 'wy', meta: { songId: id } })
const list = (id, tracks, fields = {}) => ({
  id,
  name: id,
  locationUpdateTime: null,
  list: tracks.map(track => typeof track === 'string' ? song(track) : track),
  ...fields,
})
const songs = ids => ({ defaultList: ids.map(song), loveList: [], userList: [] })
const directory = entries => ({ ...songs([]), userList: entries })
const lists = ids => directory(ids.map(id => list(id, [])))
const idsOfSongs = value => value.defaultList.map(track => track.meta.songId)
const idsOfLists = value => value.userList.map(list => list.id)

for (const { id, base, local, remote, expected, chooseLocal, chooseRemote } of fixtures.cases) {
  test(`${id}: shared song and directory ordering`, () => {
    for (const [setup, ids] of [[songs, idsOfSongs], [lists, idsOfLists]]) {
      const b = snapshot(setup(base))
      const l = setup(local)
      const r = setup(remote)
      const preview = mergePlaylists(b, l, r, hash)
      if (expected) {
        assert.deepEqual(preview.conflicts, [])
        assert.deepEqual(ids(preview.playlists), expected)
        continue
      }
      assert.deepEqual(preview.conflicts.map(({ kind }) => kind), ['order'])
      const [{ id: conflict }] = preview.conflicts
      for (const [side, wanted] of [['local', chooseLocal], ['remote', chooseRemote]]) {
        const result = mergePlaylists(b, l, r, hash, new Map([[conflict, side]]))
        assert.deepEqual(result.conflicts, [])
        assert.deepEqual(ids(result.playlists), wanted)
      }
    }
  })
}

const receipt = ({ beforeLocal, beforeRemote, planned, confirmed, id = 'previous' }) => ({
  id,
  beforeLocal: snapshot(beforeLocal),
  beforeRemote: beforeRemote ? digest(beforeRemote) : '',
  beforeRemoteMissing: beforeRemote == null,
  planned: snapshot(planned),
  confirmed,
})

for (const scenario of fixtures.recoveryCases) {
  test(`${scenario.id}: interrupted playlist write`, () => {
    const { beforeLocal, beforeRemote, planned, putStatus, local, remote, action, expected, base } = scenario
    const l = songs(local)
    const r = songs(remote)
    const pending = receipt({ beforeLocal: songs(beforeLocal), beforeRemote: songs(beforeRemote), planned: songs(planned), confirmed: putStatus === 'confirmed' })
    const result = recoverPlaylistWrite(pending, undefined, l, r, hash)
    assert.equal(result.action, action === 'restore' ? 'merge' : action)
    if (action === 'replan') {
      const replanned = mergePlaylists(snapshot(songs(base)), l, r, hash)
      assert.deepEqual(replanned.conflicts, [])
      assert.deepEqual(idsOfSongs(replanned.playlists), expected)
    } else if (action === 'restore') {
      assert.equal(digest(result.playlists), digest(r))
      assert.notEqual(digest(result.playlists), digest(l))
      assert.deepEqual(idsOfSongs(result.playlists), expected)
    } else if (expected) {
      assert.deepEqual(result.conflicts ?? [], [])
      assert.deepEqual(idsOfSongs(result.playlists), expected)
    }
  })
}

test('a failed recovery retry cannot erase an older uncertain write', () => {
  const retry = receipt({ beforeLocal: songs(['A']), beforeRemote: songs(['B']), planned: songs(['B', 'A']), confirmed: false })
  const pending = {
    ...receipt({ id: 'replacement', beforeLocal: songs([]), beforeRemote: songs(['B', 'C']), planned: songs(['B', 'C', 'D']), confirmed: false }),
    retry,
  }
  assert.equal(recoverPlaylistWrite(pending, undefined, songs(['X']), songs(['B', 'C']), hash).action, 'review')
})

test('a persisted apply marker distinguishes a subsequent deletion from an interrupted restore', () => {
  const appliedLists = songs(['B', 'A'])
  const pending = receipt({ beforeLocal: songs(['A']), beforeRemote: songs(['B']), planned: appliedLists, confirmed: true })
  const local = songs(['A'])
  const remote = songs(['B', 'A', 'C'])
  const result = recoverPlaylistWrite(pending, { id: pending.id, base: snapshot(appliedLists) }, local, remote, hash)
  assert.equal(result.action, 'merge')
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(idsOfSongs(result.playlists), ['A', 'C'])
})

test('missing remote is safe to replan only for an unconfirmed first create', () => {
  const local = songs(['A'])
  const firstCreate = receipt({ beforeLocal: local, beforeRemote: undefined, planned: local, confirmed: false })
  assert.equal(recoverPlaylistWrite(firstCreate, undefined, local, undefined, hash).action, 'replan')
  assert.equal(recoverPlaylistWrite({ ...firstCreate, confirmed: true }, undefined, local, undefined, hash).action, 'review')
  assert.equal(recoverPlaylistWrite({ ...firstCreate, beforeRemoteMissing: false }, undefined, local, undefined, hash).action, 'review')
})

test('compacted snapshots reuse exact objects from another list; never synthesize missing track fields', () => {
  const wanted = directory([list('a', ['A', 'B'], { source: 'tx', sourceListId: 'platform' })])
  const elsewhere = directory([list('a', ['A']), list('b', ['B'])])
  assert.equal(digest(restorePlaylistBase(snapshot(wanted), [elsewhere], hash)), digest(wanted))
  assert.equal(restorePlaylistBase(snapshot(wanted), [directory([list('a', ['A', { ...song('B'), singer: 'Not exact' }])])], hash), undefined)
})

test('choosing name and binding independently keeps additions on both sides', () => {
  const b = snapshot(directory([list('a', ['X'], { source: 'wy', sourceListId: 'base' })]))
  const local = directory([list('a', ['X', 'L'], { name: 'left', source: 'tx', sourceListId: 'l', locationUpdateTime: 5 })])
  const remote = directory([list('a', ['X', 'R'], { name: 'right', source: 'kg', sourceListId: 'r', locationUpdateTime: 9 })])
  const first = mergePlaylists(b, local, remote, hash)
  assert.deepEqual(first.conflicts.map(c => c.kind), ['name', 'source'])
  const result = mergePlaylists(b, local, remote, hash, new Map(first.conflicts.map(c => [c.id, c.kind === 'name' ? 'local' : 'remote'])))
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(result.playlists.userList, [list('a', ['X', 'R', 'L'], { name: 'left', source: 'kg', sourceListId: 'r', locationUpdateTime: 9 })])
})

test('delete versus edit demands a scoped choice and never removes tracks outside that list', () => {
  const base = directory([list('a', ['X']), list('b', ['X'])])
  const local = directory([list('b', ['X', 'L'])])
  const remote = directory([list('a', ['X', 'Y']), list('b', ['X'])])
  const first = mergePlaylists(snapshot(base), local, remote, hash)
  assert.deepEqual(first.conflicts.map(c => c.kind), ['playlist'])
  const result = mergePlaylists(snapshot(base), local, remote, hash, new Map([[first.conflicts[0].id, 'local']]))
  assert.deepEqual(result.playlists.userList, [list('b', ['X', 'L'], { source: undefined, sourceListId: undefined })])
})

test('simultaneous moves preserve the same track ID in two distinct destination lists', () => {
  const b = directory([list('a', ['X']), list('b', []), list('c', [])])
  const l = directory([list('a', []), list('b', ['X']), list('c', [])])
  const r = directory([list('a', []), list('b', []), list('c', ['X'])])
  const result = mergePlaylists(snapshot(b), l, r, hash)
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(result.playlists.userList.map(entry => [entry.id, entry.list.map(track => track.meta.songId)]),
    [['a', []], ['b', ['X']], ['c', ['X']]])
})

test('position timestamps are not semantic playlist differences', () => {
  const local = directory([list('a', ['X'], { locationUpdateTime: 1 })])
  const remote = directory([list('a', ['X'], { locationUpdateTime: 2 })])
  assert.equal(digest(local), digest(remote))
  assert.equal(mergePlaylists(snapshot(local), local, remote, hash).playlists.userList[0].locationUpdateTime, 2)
})

test('10,002 tracks keep both additions and do not mutate input', t => {
  const original = Array.from({ length: 10000 }, (_, i) => String(i))
  const base = songs(original)
  const local = songs([...original, 'L'])
  const remote = songs([...original, 'R'])
  const started = performance.now()
  const used = process.memoryUsage().heapUsed
  const result = mergePlaylists(snapshot(base), local, remote, hash)
  t.diagnostic(`10,002 tracks: ${Math.round(performance.now() - started)} ms, heap delta ${((process.memoryUsage().heapUsed - used) / 1048576).toFixed(1)} MiB`)
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(idsOfSongs(result.playlists), [...original, 'R', 'L'])
  assert.deepEqual(idsOfSongs(base), original)
  assert.deepEqual(idsOfSongs(local), [...original, 'L'])
  assert.deepEqual(idsOfSongs(remote), [...original, 'R'])
})
