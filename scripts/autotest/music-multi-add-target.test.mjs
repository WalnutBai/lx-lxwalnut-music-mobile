import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../../src/components/MusicMultiAddModal/MusicMultiAddModal.tsx', import.meta.url), 'utf8')
const code = ts.transpile(source, {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
  jsx: ts.JsxEmit.ReactJSX,
  esModuleInterop: true,
})
const from = { id: 'local-from' }
const local = { id: 'local-to' }
const tx = { id: 'tx__42' }
const song = { id: 'tx-song', source: 'tx', meta: { songId: '123' } }
const tick = () => new Promise((resolve) => setImmediate(resolve))

const fixture = ({ addResult } = {}) => {
  let preference
  let added = 0
  let hook = 0
  const cachedPreference = new Promise((resolve) => (preference = resolve))
  const hooks = []
  const listeners = new Set()
  const version = { tx: 1, wy: 1, kg: 1 }
  const writes = []
  const toasts = []
  const lists = { allList: [from, local] }
  const ref = {}
  const jsx = (type, props) => ({ type, props })
  const exports = {}
  const record = (name) => async (...args) => {
    writes.push([name, ...args])
    return { confirmedIds: [], fixedSongs: [] }
  }
  const mocks = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      forwardRef: (component) => component,
      useState(initial) {
        const index = hook++
        if (!Object.hasOwn(hooks, index)) hooks[index] = initial
        return [hooks[index], (value) => {
          hooks[index] = typeof value === 'function' ? value(hooks[index]) : value
        }]
      },
      useRef(initial) {
        const index = hook++
        return (hooks[index] ??= { current: initial })
      },
      useCallback: (fn) => fn,
      useEffect(fn) {
        const index = hook++
        if (!Object.hasOwn(hooks, index)) hooks[index] = fn()
      },
      useImperativeHandle: (value, factory) => (value.current = factory()),
    },
    '@/components/common/AnimatedSlideUpPanel': 'sheet',
    '@/components/common/Text': 'text',
    '@/screens/Home/Views/Setting/prts/AkSeg': 'seg',
    '@/screens/Home/Views/Setting/prts/useAk': { useAk: () => ({ ak: {}, s: (value) => value }) },
    './List': 'playlist-list',
    '../MusicAddModal/AddMusicPanel': 'add-music',
    '@/utils/tools': { toast: (message) => toasts.push(message) },
    '@/store/setting/action': {},
    '@/lang': { useI18n: () => (key) => key },
    '@/core/list': {
      addListMusics: async (...args) => {
        writes.push(['local add', ...args])
        await addResult?.()
      },
      removeListMusics: record('local remove'),
    },
    '@/store/list/state': lists,
    '@/store/setting/state': { setting: { 'list.addMusicLocationType': 'bottom' } },
    '@/store/setting/hook': { useSettingValue: () => 'bottom' },
    '@/utils/data': { getPlaylistType: () => cachedPreference, savePlaylistType() {} },
    '@/utils/musicSdk/wy/user': { manipulatePlaylistTracks: record('wy add') },
    '@/utils/musicSdk/tx/user': { addSongToPlaylist: record('tx add') },
    '@/utils/musicSdk/tx/qqTrackIdentity': { resolveQQTrack: () => ({ songId: '123' }) },
    '@/utils/musicSdk/kg/utils/api': { addSongsToPlaylist: record('kg add') },
    '@/store/user/action': {},
    '@/core/playlistTrackChanges': { publishPlaylistTrackChanges() {} },
    '@/core/platformPlaylists': { commitPlatformTracksWrite: () => true },
    '@/core/platformPlaylistSession': {
      capturePlaylistAccount: (platform) => ({ source: platform, version: version[platform] }),
      isCurrentPlaylistAccount: (account) => version[account.source] === account.version,
    },
    'react-native': { View: 'view' },
    '@/store/user/hook.ts': { useWyUid: () => '' },
    '@/utils/log': { log: { error() {} } },
    '@/utils/txSongMetaFix': {},
  }
  const global = {
    state_event: {
      on(name, listener) {
        assert.equal(name, 'configUpdated')
        listeners.add(listener)
      },
      off(_, listener) {
        listeners.delete(listener)
      },
    },
  }
  runInNewContext(code, {
    exports,
    global,
    require(id) {
      assert.ok(Object.hasOwn(mocks, id), 'Missing mock: ' + id)
      return mocks[id]
    },
    requestAnimationFrame: (callback) => callback(),
  })
  const render = () => {
    hook = 0
    const sheet = exports.default({ onAdded: () => added++ }, ref).props
    sheet.ref.current = { setVisible() {} }
    const panel = sheet.children?.props
    return panel && { ...panel, list: panel.children[0].props, tabs: panel.tabs.props }
  }
  render()
  ref.current.show({ selectedList: [song], listId: from.id, isMove: true })
  return { render, preference, listeners, version, writes, toasts, lists, get added() { return added } }
}

test('a selected QQ row cannot confirm as local, even using its pre-render callback', async () => {
  const f = fixture()
  f.render().tabs.onSelect('tx')
  const oldRows = f.render().list
  oldRows.onPress(tx)
  const beforeSwitch = f.render()
  assert.equal(beforeSwitch.list.selectedId, tx.id)
  assert.equal(beforeSwitch.confirmDisabled, false)

  beforeSwitch.tabs.onSelect('local')
  beforeSwitch.onConfirm()
  oldRows.onPress(tx)
  const localPanel = f.render()
  assert.equal(localPanel.confirmDisabled, true)
  assert.equal(localPanel.list.selectedId, undefined)
  localPanel.onConfirm()
  assert.equal(f.writes.length, 0)
  assert.equal(f.added, 0)

  localPanel.list.onPress(local)
  f.render().onConfirm()
  await tick()
  assert.deepEqual(f.writes.map((entry) => entry.slice(0, 2)), [
    ['local add', local.id],
    ['local remove', from.id],
  ])
  assert.deepEqual(Array.from(f.writes[1][2]), [song.id])
  assert.equal(f.added, 1)
})

test('changing account clears the target and rejects stale confirm/row callbacks', () => {
  const f = fixture()
  f.render().tabs.onSelect('tx')
  const oldRows = f.render().list
  oldRows.onPress(tx)
  const beforeSwitch = f.render()
  f.version.tx++
  beforeSwitch.onConfirm()
  for (const listener of f.listeners) listener(['common.tx_cookie'])
  oldRows.onPress(tx)
  assert.equal(f.render().confirmDisabled, true)
  assert.equal(f.writes.length, 0)
  assert.equal(f.added, 0)
})

test('an asynchronously restored preference clears an incompatible local row', async () => {
  const f = fixture()
  f.render().list.onPress(local)
  const beforePreference = f.render()
  f.preference('tx')
  await tick()
  beforePreference.onConfirm()
  assert.equal(f.render().tabs.activeId, 'tx')
  assert.equal(f.render().confirmDisabled, true)
  assert.equal(f.writes.length, 0)
})

test('a tab picked by the user is not overwritten by a late preference', async () => {
  const f = fixture()
  f.render().tabs.onSelect('wy')
  f.preference('tx')
  await tick()
  assert.equal(f.render().tabs.activeId, 'wy')
})

test('a missing target or the same local source never calls move or reports success', () => {
  for (const destination of [from, local]) {
    const f = fixture()
    f.render().list.onPress(destination)
    if (destination === local) f.lists.allList.pop()
    f.render().onConfirm()
    assert.equal(f.render().confirmDisabled, true)
    assert.equal(f.writes.length, 0)
    assert.equal(f.added, 0)
    assert.deepEqual(f.toasts, ['list_edit_action_tip_move_failed'])
  }
})

test('a rejected local add never removes the source or reports move success', async () => {
  const f = fixture({ addResult: async () => { throw new Error('disk write failed') } })
  f.render().list.onPress(local)
  f.render().onConfirm()
  await tick()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  assert.deepEqual(f.toasts, ['list_edit_action_tip_move_failed'])
  assert.equal(f.added, 0)
})

test('a destination deleted while adding does not remove the source', async () => {
  let finish
  const f = fixture({ addResult: () => new Promise((resolve) => (finish = resolve)) })
  f.render().list.onPress(local)
  f.render().onConfirm()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  f.lists.allList.pop()
  finish()
  await tick()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  assert.deepEqual(f.toasts, ['list_edit_action_tip_move_failed'])
  assert.equal(f.added, 0)
})
