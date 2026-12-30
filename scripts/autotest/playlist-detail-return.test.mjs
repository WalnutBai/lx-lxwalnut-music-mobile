import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const load = (file) => {
  const source = readFileSync(new URL('../../src/screens/SonglistDetail/' + file, import.meta.url), 'utf8')
  const module = { exports: {} }
  new Function('exports', ts.transpile(source, { module: ts.ModuleKind.CommonJS }))(module.exports)
  return module.exports
}
const { createPlaybackReturnTracker } = load('playbackReturn.ts')
const { projectPlaylistDetail, resolvePlaylistClickIndex } = load('detailDisplay.ts')
const home = { componentId: 'home-1', componentName: 'home' }
const player = { componentId: 'player-1', componentName: 'player' }
const modal = { componentId: 'modal-1', componentName: 'modal' }

test('returns only to the original detail, once, not on playback or player dialogs', () => {
  const track = createPlaybackReturnTracker(home.componentId, player.componentName, true)
  for (const event of [home, player, modal, player, player]) assert.equal(track(event, true), false)
  assert.equal(track(home, true), true)
  assert.equal(track(home, true), false)
  assert.equal(track(player, true), false)
  assert.equal(track(home, false), false)
  assert.equal(track(home, true), false)
})

test('cannot arm while its original playlist is not visible', () => {
  const track = createPlaybackReturnTracker(home.componentId, player.componentName, false)
  assert.equal(track(player, true), false)
  assert.equal(track(home, true), false)
  assert.equal(track(modal, true), false)
  assert.equal(track(player, true), false)
  assert.equal(track(home, true), false)
})


test('fresh detail replaces an older directory cover/count, including a confirmed empty list', () => {
  const directory = { name: 'directory', img: 'old-cover', total: 12, desc: 'old-description' }
  const fresh = projectPlaylistDetail(directory, { name: 'detail', img: 'new-cover', desc: '' }, 0)
  assert.deepEqual([fresh.name, fresh.imgUrl, fresh.total, fresh.desc], ['detail', 'new-cover', 0, ''])
  assert.equal(projectPlaylistDetail(directory, { img: '' }).imgUrl, 'old-cover')
  assert.equal(projectPlaylistDetail(directory, { img: '' }, 0).imgUrl, '')
})

test('歌单搜索点击按可见歌曲 ID 映射到完整播放队列', () => {
  const full = [{ id: 'first' }, { id: 'second' }, { id: 'third' }]
  assert.equal(resolvePlaylistClickIndex([full[2]], full, 0), 2)
  assert.equal(resolvePlaylistClickIndex([full[1]], full, 0), 1)
  assert.equal(resolvePlaylistClickIndex([{ id: 'deleted' }], full, 0), -1)
})
