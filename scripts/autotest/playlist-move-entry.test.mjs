import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = (path, mocks, refFactory = (value) => ({ current: value })) => {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  })
  const exports = {}
  const jsx = (type, props) => ({ type, props })
  runInNewContext(outputText, {
    exports,
    require: (module) =>
      mocks[module] ?? {
        react: {
          forwardRef: (render) => render,
          useCallback: (callback) => callback,
          useMemo: (factory) => factory(),
          useEffect: () => {},
          useImperativeHandle: () => {},
          useRef: refFactory,
          useState: (initial) => [initial, () => {}],
        },
        'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
        '@/lang': { useI18n: () => (key) => key },
        '@/store/setting/hook.ts': { useSettingValue: () => true },
        '@/utils/tools': { createStyle: (style) => style },
      }[module] ?? {},
  })
  return exports.default
}

test('the live playlist menu adds and dispatches Move only when a move handler is supplied', () => {
  const menu = load('src/components/OnlineList/ListMenu.tsx', {})
  const find = (root) => root.props.children[0].props
  assert.equal(find(menu({})).menus.some(({ action }) => action === 'move'), false)
  let called = 0
  const props = find(menu({ onMove: () => called++ }))
  const action = props.menus.find(({ action }) => action === 'move')
  assert.equal(action.label, 'move_to')
  props.onPress(action)
  assert.equal(called, 1)
})

const openList = ({ useLocalData = true, listId = 'local-1' } = {}) => {
  const songs = [{ id: 'one' }, { id: 'two' }]
  const calls = []
  let refNo = 0
  const state = { allList: [{ id: 'local-1' }] }
  const onlineList = load(
    'src/components/OnlineList/index.tsx',
    {
      'react-native': { View: 'View' },
      './List': 'Rows',
      './ListMenu': 'ListMenu',
      '@/components/MusicAddModal': 'Single',
      '@/components/MusicMultiAddModal': 'Multi',
      '@/components/Selection/SelectionContext': { SelectionUiContext: { Provider: 'Provider' } },
      '@/components/Selection/useSelection': () => ({
        selectedSet: new Set(songs.map(({ id }) => id)),
        selectedIds: songs.map(({ id }) => id),
        isAllSelected: () => true,
        isRangeAvailable: () => true,
      }),
      '@/store/list/state': state,
      '@/config/constant': { LIST_IDS: { TEMP: 'temp' } },
    },
    (value) => {
      switch (refNo++) {
        case 0: return { current: { getList: () => songs } }
        case 1: return { current: { show: (args) => calls.push(['single', args]) } }
        case 2: return { current: { show: (args) => calls.push(['multi', args]) } }
        default: return { current: value }
      }
    }
  )
  const tree = onlineList({ useLocalData, listId })
  const actions = tree.props.value.actions
  const menu = tree.props.children.props.children.find((child) => child?.type === 'ListMenu').props
  return { menu, move: actions.find(({ key }) => key === 'move'), calls, songs, state }
}

test('real playlist view routes local row and selection moves to their existing modals', () => {
  const detail = read('src/screens/SonglistDetail/MusicList.tsx')
  assert.match(detail, /const locateKey = useLocalData \? info.id :/)
  assert.match(detail, /<OnlineList[\s\S]*?listId=\{locateKey\}[\s\S]*?useLocalData=\{useLocalData\}/)
  const f = openList()
  assert.equal(f.move.hidden, false)
  f.menu.onMove({ musicInfo: f.songs[0], selectedList: [] })
  f.move.onPress()
  assert.equal(f.calls.map(([name]) => name).join(','), 'single,multi')
  for (const [, request] of f.calls) {
    assert.equal(request.isMove, true)
    assert.equal(request.listId, 'local-1')
  }
  assert.equal(f.calls[0][1].musicInfo, f.songs[0])
  assert.deepEqual(Array.from(f.calls[1][1].selectedList), f.songs)
  f.state.allList.length = 0
  f.move.onPress()
  assert.equal(f.calls.length, 2)
})

test('unsaved and remote playlists never expose move in the live list', () => {
  for (const props of [{ useLocalData: false }, { listId: 'virtual-day-mix' }]) {
    const f = openList(props)
    assert.equal(f.move.hidden, true)
    assert.equal(f.menu.onMove, undefined)
    f.move.onPress()
    assert.deepEqual(f.calls, [])
  }
})


test('local source rows refresh when storage updates the same cached list array in place', async () => {
  const source = read('src/screens/Home/Views/Mylist/MusicList/index.tsx')
  const matched = /const handleChange = \(ids: string\[\]\) => \{[\s\S]*?\n    \}\n    global\.app_event\.on\('myListMusicUpdate', handleChange\)/.exec(source)
  assert.ok(matched)
  const code = ts.transpileModule(matched[0].split("\n    global.app_event.on")[0] + '\nexports.handleChange = handleChange', {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const localList = [{ id: 'moved' }, { id: 'kept' }]
  let rendered = localList
  let refreshes = 0
  const exports = {}
  const detail = { id: 'source', list: localList, total: 2 }
  runInNewContext(code, {
    exports,
    currentList: { id: 'source' },
    cancelled: false,
    getListMusics: async () => localList,
    songlistState: { listDetailInfo: detail },
    logListHead: () => {},
    setCollectedMusics: (next) => {
      if (Object.is(next, rendered)) return
      rendered = next
      refreshes++
    },
  })
  localList.splice(0, 1)
  exports.handleChange(['source'])
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(refreshes, 1)
  assert.notEqual(rendered, localList)
  assert.equal(detail.total, 1)
  assert.equal(rendered[0].id, 'kept')
})
