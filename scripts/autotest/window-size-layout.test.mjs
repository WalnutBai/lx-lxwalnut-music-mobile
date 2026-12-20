import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function load(source, bindings = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  })
  runInNewContext(outputText, { module, exports: module.exports, ...bindings })
  return module.exports
}

test('layout hook switches from full screen to the current split-screen dimensions', () => {
  let dimensions = { width: 900, height: 450, scale: 1 }
  let memo
  let keys
  const hook = load(readFileSync(new URL('../../src/utils/hooks/useWindowSize.ts', import.meta.url), 'utf8'), {
    require: (name) => {
      if (name === '@/utils/windowMetrics') return { useWindowDimensions: () => dimensions }
      assert.equal(name, 'react')
      return { useMemo: (create, nextKeys) => {
        if (!keys || nextKeys.some((value, i) => keys[i] !== value)) {
          memo = create()
          keys = nextKeys
        }
        return memo
      } }
    },
  }).default
  const fullScreen = hook()
  dimensions = { width: 360, height: 450, scale: 1 }
  assert.equal(fullScreen.width, 900)
  const splitScreen = hook()
  assert.notEqual(splitScreen, fullScreen)
  assert.equal(splitScreen.width, 360)
  assert.equal(splitScreen.height, 450)
  assert.equal(hook(), splitScreen)
})

test('row info uses current window, preserving the medium and single list rules', () => {
  const src = readFileSync(new URL('../../src/utils/tools.ts', import.meta.url), 'utf8')
  const rowInfo = src.slice(src.indexOf('export const isHorizontalMode'), src.indexOf('export const toMD5'))
  let window = { width: 980, height: 460 }
  const api = load(rowInfo, { Dimensions: { get: (name) => {
    assert.equal(name, 'window')
    return window
  } } })
  assert.equal(api.getRowInfo('full').rowNum, 2)
  assert.equal(api.getRowInfo('medium').rowWidth, '50%')
  assert.equal(api.getRowInfo('single').rowWidth, '100%')
  window = { width: 720, height: 460 }
  assert.equal(api.getRowInfo('full').rowNum, 2)
  assert.equal(api.getRowInfo('medium').rowNum, undefined)
  window = { width: 350, height: 460 }
  assert.equal(api.getRowInfo('full').rowWidth, '100%')
})

test('mounted local playlist switches columns and pending song location uses the committed layout', async () => {
  const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  let dimensions = { width: 950, height: 500 }
  const tools = read('src/utils/tools.ts')
  const { getRowInfo } = load(
    tools.slice(tools.indexOf('export const isHorizontalMode'), tools.indexOf('export const toMD5')),
    { Dimensions: { get: () => ({ width: 950, height: 500 }) } }
  )
  const songs = Array.from({ length: 8 }, (_, index) => ({ id: String(index), source: 'local' }))
  const refs = []
  const scrolls = []
  const imperative = {}
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
  let getMusic = async () => songs
  const memos = []
  let refIndex, memoIndex, layoutEffects, effects, firstRender = true, locator
  const memo = (create, deps) => {
    const index = memoIndex++
    const prev = memos[index]
    if (prev && deps.every((dep, i) => Object.is(dep, prev.deps[i]))) return prev.value
    const value = create()
    memos[index] = { deps, value }
    return value
  }
  const react = {
    forwardRef: (render) => render,
    useMemo: memo,
    useRef: (value) => {
      const index = refIndex++
      return refs[index] ?? (refs[index] = { current: value })
    },
    useState: (initial) => [initial, () => {}],
    useLayoutEffect: (fn) => layoutEffects.push(fn),
    useEffect: (fn) => { if (firstRender) effects.push(fn) },
    useCallback: (fn, deps) => memo(() => fn, deps),
    useImperativeHandle: (ref, create) => layoutEffects.push(() => Object.assign(ref, create())),
  }
  const events = { on() {}, off() {} }
  const mocks = {
    react,
    'react-native': { FlatList: 'FlatList', View: 'View', Keyboard: {} },
    '@/core/player/player': {},
    '@/components/OnlineList/ListItem': {},
    '@/store/list/state': { default: { activeListId: 'local' } },
    '@/store/player/state': { default: { playMusicInfo: { listId: 'local' }, playInfo: { playIndex: 5 } } },
    '@/utils/data': { getListPrevSelectId: async () => 'local', getListPosition: async () => 0 },
    '@/core/list': { getListMusics: () => getMusic() },
    './ListItem': { ITEM_HEIGHT: 40 },
    '@/utils/tools': { getRowInfo, createStyle: (x) => x },
    '@/utils/pixelRatio': { getPageScale: () => 1 },
    '@/utils/hooks': { useWindowSize: () => dimensions },
    '@/store/common/hook': { useFontSize: () => 1 },
    '@/config/constant': { LIST_ITEM_HEIGHT: 40 },
    '@/store/player/hook': { usePlayMusicInfo: () => ({ listId: 'local' }), usePlayInfo: () => ({ playIndex: 5 }) },
    '@/store/list/hook': { useActiveListId: () => 'local' },
    '@/store/setting/hook': { useSettingValue: () => false },
    '@/hooks/useBottomPlayerSafePadding': { useBottomPlayerSafePadding: () => 0 },
    '@/core/listLocator': {
      isUserListKey: () => true,
      getPlayingMusicInfo: () => songs[5],
      registerListLocator: (_matches, entry) => { locator = entry; return () => {} },
    },
  }
  const List = load(read('src/screens/Home/Views/Mylist/MusicList/List.tsx'), {
    require: (name) => { assert.ok(name in mocks, name); return mocks[name] },
    React: { createElement: (type, props, child) => ({ type, props, child }) },
    global: { lx: {}, state_event: events, app_event: events },
    requestAnimationFrame: (fn) => queueMicrotask(fn),
  }).default
  const render = (width, height) => {
    dimensions = { width, height }
    refIndex = 0
    memoIndex = 0
    layoutEffects = []
    effects = []
    const list = List({ showCover: false }, imperative).child
    list.props.ref.current = { scrollToIndex: ({ index }) => scrolls.push(index), scrollToOffset() {} }
    layoutEffects.forEach((fn) => fn())
    effects.forEach((fn) => fn())
    firstRender = false
    return list.props
  }

  const wide = render(950, 500)
  assert.equal(wide.numColumns, 2)
  await flush()
  assert.equal(locator.scroll(songs[5], 'local'), true)
  await flush()
  assert.equal(scrolls.pop(), 2)

  let finish
  getMusic = () => new Promise((resolve) => { finish = resolve })
  imperative.scrollToInfo(songs[5])
  const narrow = render(360, 500)
  assert.equal(narrow.numColumns ?? 1, 1)
  assert.notEqual(narrow.key, wide.key)
  finish(songs)
  await flush()
  assert.equal(scrolls.pop(), 5)

  // Only height changes here. Both dimensions must participate in the row config.
  const wideAgain = render(360, 250)
  assert.equal(wideAgain.numColumns, 2)
  assert.equal(wideAgain.key, wide.key)
  getMusic = async () => songs
  assert.equal(locator.scroll(songs[5], 'local'), true)
  await flush()
  assert.equal(scrolls.pop(), 2)
})
