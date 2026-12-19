import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import ts from 'typescript'

const load = (path, mocks, globals = {}) => {
  const source = readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
  const code = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  })
  const exports = {}
  runInNewContext(code, {
    exports,
    require(id) {
      assert.ok(Object.hasOwn(mocks, id), 'Missing mock ' + id)
      return mocks[id]
    },
    ...globals,
  })
  return exports
}

const tick = () => new Promise(resolve => setImmediate(resolve))
const song = id => ({ id, source: 'tx', name: id, meta: {} })
const ids = list => Array.from(list, track => track.id)
const page = (list, total, number, img = 'fresh') => ({
  id: '42', source: 'tx', info: { img }, total, page: number, maxPage: Math.ceil(total / 30), limit: 30, list,
})

const fixture = (favorite = false, cached = true) => {
  const effects = []
  const hooks = []
  const reads = []
  const timers = new Map()
  const header = []
  const toasts = []
  const listeners = new Map()
  let visible = true
  let timerId = 0
  let hookIndex = 0
  let accountVersion = 1
  let info = { source: 'tx', id: '42', img: 'entry', total: 90 }
  const sameDeps = (left, right) => left && right && left.length === right.length &&
    left.every((value, i) => Object.is(value, right[i]))
  const remember = (create, deps) => {
    const index = hookIndex++
    const previous = hooks[index]
    if (previous && sameDeps(deps, previous.deps)) return previous.value
    const value = create()
    hooks[index] = { value, deps }
    return value
  }
  const trackEffect = (fn, deps) => {
    const index = hookIndex++
    const previous = hooks[index]
    if (previous && sameDeps(deps, previous.deps)) return
    effects.push(() => {
      previous?.cleanup?.()
      hooks[index] = { deps, cleanup: fn() }
    })
  }
  let shown = []
  let status
  const nativeList = {
    setList(list) { shown = list },
    setStatus(value) { status = value },
    deferAutoLoadMore() {},
  }
  const initial = cached ? page([song('A'), song('B'), song('C')], 90, 2, 'cached') : page([], 0, 1, '')
  const state = { listDetailInfo: initial }
  const identity = { getQQLikedSongKey: track => track.id }
  const changes = load('core/playlistTrackChanges.ts', {
    './songlist': {},
    './syncSourceList': { getSourceListIdentity: (_source, id) => id },
    '@/store/user/state': {},
    '@/utils/musicSdk/tx/qqTrackIdentity': identity,
  })
  const failRead = () => { throw new Error('unexpected alternate request') }
  const component = load('screens/SonglistDetail/MusicList.tsx', {
    'react/jsx-runtime': { jsx: (_tag, props) => props },
    react: {
      forwardRef: fn => fn,
      useRef: value => remember(() => ({ current: hookIndex === 1 ? nativeList : value }), []),
      useState: value => remember(() => [value, () => {}], []),
      useEffect: trackEffect,
      useLayoutEffect: trackEffect,
      useImperativeHandle: (ref, create, deps) => { ref.current = remember(create, deps) },
      useCallback: (fn, deps) => remember(() => fn, deps),
    },
    '@/components/OnlineList': {},
    '@/core/songlist': {
      getListDetail: failRead,
      getListDetailAll: failRead,
      getFreshPlaylistPrefix(source, id, through, force) {
        return new Promise((resolve, reject) => reads.push({ source, id, through, force, resolve, reject }))
      },
      getPlaylistDetailGeneration() { return {} },
      needsPlaylistPageRebuild() { return false },
      setListDetail(result, id, number) {
        assert.equal(id, info.id)
        assert.equal(number, 1)
        state.listDetailInfo = { ...result }
        return state.listDetailInfo
      },
      clearListDetail: () => { state.listDetailInfo = page([], 0, 1) },
      setListDetailInfo(source, id) { Object.assign(state.listDetailInfo, { source, id }) },
    },
    '@/store/songlist/state': { __esModule: true, default: state },
    './listAction': {},
    './state': { useListInfo: () => info },
    './detailDisplay': load('screens/SonglistDetail/detailDisplay.ts', {}),
    '@/store/player/state': {},
    '@/config/constant': {},
    '@/store/list/state': {},
    '@/core/list': {},
    '@/store/user/hook': { useTxSubscribedPlaylists: () => [], useWySubscribedPlaylists() {}, useKgSubscribedPlaylists() {} },
    '@/core/playlistTrackChanges': changes,
    '@/core/platformPlaylists': { isOwnFavoriteList: () => favorite },
    '@/core/platformPlaylistSession': { capturePlaylistAccount: () => ({ version: accountVersion }), isCurrentPlaylistAccount: account => account.version === accountVersion },
    '@/utils/debugLog': { logListHead() {} },
    '@/utils/tools': { toast: value => toasts.push(value) },
    '@/utils/listSearch': { filterOnlineList: list => list },
    '@/core/listLocator': { registerListLocator: () => () => {} },
    '@/store/setting/hook': { useSettingValue() {} },
  }, {
    global: { app_event: { on: (name, fn) => listeners.set(name, fn), off: name => listeners.delete(name) } },
    setTimeout: fn => { timers.set(++timerId, fn); return timerId },
    clearTimeout: id => timers.delete(id),
  }).default
  const api = {}
  const props = { searchText: '', isDetailVisible: () => visible, onDetailLoaded: value => header.push(value) }
  let view
  const render = (next = {}, nextInfo = info) => {
    Object.assign(props, next)
    info = nextInfo
    hookIndex = 0
    view = component(props, api)
    effects.splice(0).forEach(effect => effect())
  }
  render()
  return {
    get api() { return api.current },
    get view() { return view },
    render, reads, timers, header, toasts,
    setAccountVersion: value => { accountVersion = value },
    hide: () => { visible = false },
    setDetail: value => { state.listDetailInfo = value },
    detail: () => state.listDetailInfo,
    unmount: () => hooks.forEach(hook => hook?.cleanup?.()),
    write: data => listeners.get('playlist_updated')({ source: 'tx', listId: '42', ...data }),
    show: () => ids(shown),
    status: () => status,
    async flushTimers() {
      const queued = [...timers.values()]
      timers.clear()
      queued.forEach(fn => fn())
      await tick()
    },
  }
}

test('ordinary writes apply once, reject an older response, and coalesce into one current prefix refresh', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  assert.deepEqual(p.show(), ['A', 'B', 'C'])
  p.write({ removed: [song('A'), song('B')] })
  assert.deepEqual(p.show(), ['C'])
  assert.equal(p.header.at(-1).total, 88)
  p.write({ added: [song('D')] })
  assert.deepEqual(p.show(), ['C', 'D'])
  assert.equal(p.timers.size, 1)
  p.reads[0].resolve(page([song('old')], 90, 2))
  await tick()
  assert.deepEqual(p.show(), ['C', 'D'])
  await p.flushTimers()
  assert.deepEqual(p.reads.map(r => [r.through, r.force]), [[2, true], [2, true]])
  p.reads[1].resolve(page([], 0, 1, ''))
  await tick()
  assert.deepEqual(p.show(), [])
  assert.equal(p.header.at(-1).total, 0)
  assert.equal(p.header.at(-1).imgUrl, '')
  assert.equal(p.status(), 'end')
})

test('favorites write updates the current rows without a read; manual and automatic failures differ', async () => {
  const p = fixture(true)
  await p.api.loadList('tx', '42')
  p.reads[0].reject(new Error('network'))
  await tick()
  assert.deepEqual(p.toasts, [])
  p.write({ likes: true, removed: [song('B')] })
  assert.deepEqual(p.show(), ['A', 'C'])
  await p.flushTimers()
  assert.equal(p.reads.length, 1)
  p.view.onRefresh()
  assert.equal(p.status(), 'refreshing')
  assert.equal(p.reads[1].through, 1)
  p.reads[1].reject(new Error('network'))
  await tick()
  assert.deepEqual(p.toasts, ['歌单更新失败'])
  assert.deepEqual(p.show(), ['A', 'C'])
  assert.equal(p.status(), 'idle')
})

test('ordinary count-only writes leave rows intact and do not read an already left detail', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  p.write({ unconfirmed: true, addedCount: 8 })
  assert.deepEqual(p.show(), ['A', 'B', 'C'])
  assert.equal(p.header.at(-1).total, 98)
  p.hide()
  await p.flushTimers()
  assert.equal(p.reads.length, 1)
  p.unmount()
  assert.equal(p.timers.size, 0)
})

test('a like during the first uncached favorites read finishes the already requested entry load', async () => {
  const p = fixture(true, false)
  const firstLoad = p.api.loadList('tx', '42')
  assert.equal(p.reads.length, 1)
  p.write({ likes: true, added: [song('NEW')] })
  p.reads[0].resolve(page([song('old')], 30, 1))
  await firstLoad
  assert.deepEqual(p.show(), ['NEW'])
  await p.flushTimers()
  assert.deepEqual(p.reads.map(r => r.through), [1, 1])
  p.reads[1].resolve(page([song('NEW'), song('OTHER')], 50, 1))
  await tick()
  assert.deepEqual(p.show(), ['NEW', 'OTHER'])
  assert.equal(p.header.at(-1).total, 50)
  assert.equal(p.status(), 'idle')
})

test('a write-triggered refresh from a hidden detail cannot overwrite another playlist', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  p.write({ removed: [song('B')] })
  await p.flushTimers()
  assert.equal(p.reads.length, 2)
  const other = { ...page([song('OTHER')], 200, 3), id: '97' }
  p.hide()
  p.setDetail(other)
  p.reads[1].resolve(page([song('LATE')], 90, 2))
  await tick()
  assert.deepEqual(p.detail(), other)
  assert.deepEqual(p.show(), ['A', 'C'])
})

test('a visible detail can reclaim the shared slot on pagination and request its prefix', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  p.reads[0].resolve(page([song('A'), song('B'), song('C')], 90, 2))
  await tick()
  p.setDetail({ ...page([song('OTHER')], 90, 3), id: '97' })
  p.view.onLoadMore()
  assert.equal(p.reads.at(-1).through, 3)
  assert.equal(p.detail().id, '42')
  assert.deepEqual(p.show(), ['A', 'B', 'C'])
  p.reads.at(-1).resolve(page([song('A'), song('B'), song('C'), song('D')], 90, 3))
  await tick()
  assert.deepEqual(p.show(), ['A', 'B', 'C', 'D'])
  assert.equal(p.status(), 'end')
})

test('late first-song cover does not clear leaderboard rows or send another request', async () => {
  for (const initialCover of ['', 'cached']) {
    const p = fixture(false, false)
    const requests = []
    const makeLoader = cover => ({
      getPage: async (...args) => {
        requests.push(args)
        return page([song('A'), song('B')], 2, 1, cover)
      },
    })
    p.render({ loader: makeLoader(initialCover) }, { source: 'tx', id: '42', name: '榜单', img: initialCover })
    await p.api.loadList('tx', '42')
    assert.deepEqual(p.show(), ['A', 'B'])
    if (!initialCover) {
      p.render({ loader: makeLoader('first-song') }, { source: 'tx', id: '42', name: '新标题', img: 'first-song' })
    }
    assert.deepEqual(p.show(), ['A', 'B'])
    assert.equal(p.status(), 'end')
    assert.deepEqual(requests, [[1, false]])
  }
})

test('a real list or mode change clears the visible rows', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  assert.deepEqual(p.show(), ['A', 'B', 'C'])
  p.render({}, { source: 'tx', id: '97' })
  assert.deepEqual(p.show(), [])
  p.api.loadLocalList([song('local')])
  assert.deepEqual(p.show(), ['local'])
  p.render({ useLocalData: true })
  assert.deepEqual(p.show(), [])
})

test('switching the online account clears old tracks and rejects its in-flight response', async () => {
  const p = fixture()
  await p.api.loadList('tx', '42')
  assert.deepEqual(p.show(), ['A', 'B', 'C'])
  p.setAccountVersion(2)
  p.render()
  assert.deepEqual(p.show(), [])
  assert.equal(p.reads.length, 2)
  p.reads[0].resolve(page([song('old')], 1, 1))
  await tick()
  assert.deepEqual(p.show(), [])
  p.reads[1].resolve(page([song('new')], 1, 1))
  await tick()
  assert.deepEqual(p.show(), ['new'])
})
