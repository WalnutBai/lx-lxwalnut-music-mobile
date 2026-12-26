import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const path = '../../src/components/MusicAddModal/MusicAddModal.tsx'
const { outputText, diagnostics } = ts.transpileModule(
  readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  }
)
assert.deepEqual(diagnostics, [])

const kgApiSource = ts.transpileModule(
  readFileSync(new URL('../../src/utils/musicSdk/kg/utils/api.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    reportDiagnostics: true,
  }
)
assert.deepEqual(kgApiSource.diagnostics, [])

const kgAddFixture = (request) => {
  const exports = {}
  const mocks = {
    axios: request,
    'react-native-quick-md5': { stringMd5: () => 'fake-md5' },
    '@craftzdog/react-native-buffer': { Buffer },
    './crypto': {},
    './shared': { generateDeviceId: () => 'test-device', generateMid: () => 'test-mid' },
    '@/utils/common': {},
    '@/utils/hooks/useCookieGuard': {},
    '@/utils/accountInfo': {},
    '@/utils/request': { fetchIsolatedProfile: () => assert.fail('add must not request a user profile') },
  }
  runInNewContext(kgApiSource.outputText, {
    exports,
    global: { lx: {} },
    require: (name) => {
      assert.ok(Object.hasOwn(mocks, name), 'Missing mock ' + name)
      return mocks[name]
    },
  })
  return exports.addSongToPlaylist
}

const modalFixture = (source, {
  isMove = true,
  trackSource = source,
  addResult,
  kgResponse,
  failLocalRemove = false,
  switchDuringAdd = false,
  replies = {},
} = {}) => {
  const actions = []
  let currentVersion = 1
  const musicInfo = {
    id: trackSource + '_local_42', source: trackSource, name: 'song',
    meta: { songId: 42, hash: 'fake-hash' },
  }
  const fromListId = 'local-source-list'
  const listInfo = {
    wy: { id: '17' },
    tx: { id: 'tx__17' },
    kg: { id: 'kg__collection-id', listid: 17 },
    local: { id: 'local-target-17' },
  }[source]
  const add = async (...args) => {
    actions.push(['add', ...args])
    if (switchDuringAdd) currentVersion++
    return replies[args[0]] ?? addResult ?? { success: true, confirmedIds: ['42'], isLikedPlaylist: true, song: { fileid: 1, hash: 'fake-hash' } }
  }

  const isCurrentPlaylistAccount = (account) => account.version === currentVersion
  const jsx = (type, props) => ({ type, props })
  const List = () => {}
  const states = []
  const refs = []
  const listeners = new Set()
  const ref = { current: null }
  let stateIndex = 0
  let refIndex = 0
  let mounted = false
  const mocks = {
    '@/core/platformPlaylists': {
      isOwnFavoriteList: (_account, id) => id === source + '__17',
      commitPlatformTracksWrite: (account, likes, apply, change) => {
        if (!isCurrentPlaylistAccount(account)) return false
        actions.push(['commit', likes, change.likes.ids[0], change.likes.liked])
        apply?.()
        return true
      },
    },
    '@/core/platformPlaylistSession': {
      capturePlaylistAccount: (source) => ({ source, cookie: kgResponse ? 'userid=9; token=test' : 'fake-cookie', version: currentVersion }),
      isCurrentPlaylistAccount,
    },
    react: {
      forwardRef: (render) => render,
      useState: (initial) => {
        const i = stateIndex++
        if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial
        return [states[i], (value) => states[i] = typeof value === 'function' ? value(states[i]) : value]
      },
      useRef: (initial) => {
        const i = refIndex++
        return refs[i] ??= { current: initial }
      },
      useEffect: (effect) => { if (!mounted) effect() },
      useMemo: (create) => create(),
      useImperativeHandle: (ref, create) => { ref.current = create() },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/components/common/AnimatedSlideUpPanel': 'AnimatedSlideUpPanel',
    '@/components/common/Text': 'Text',
    './AddMusicPanelV2': 'AddMusicPanelV2',
    '@/utils/hooks': {
      useKeyboard: () => ({ keyboardShown: false, keyboardHeight: 0 }),
      useWindowSize: () => ({ height: 800 }),
    },
    '@/store/setting/action': {},
    '@/store/setting/hook': { useSettingValue: () => 'top' },
    '@/screens/Home/Views/Setting/prts/useAk': { useAk: () => ({ ak: {}, s: (n) => n }) },
    '@/utils/tools': { toast: (message) => actions.push(['toast', message]) },
    './List': List,
    '@/utils/musicSdk/wy/user': {
      manipulatePlaylistTracks: (method, id, songs, account) => {
        assert.equal(method, 'add')
        assert.equal(account.source, 'wy')
        return add(id, songs[0])
      },
    },
    '@/utils/musicSdk/tx/user': {
      addSongToPlaylist: (id, songs) => add(id, songs[0]),
    },
    '@/utils/musicSdk/tx/qqTrackIdentity': {
      getQQLikedSongKey: () => '42',
      resolveQQTrack: () => ({ songId: '42' }),
    },
    '@/utils/musicSdk/kg/utils/api': {
      addSongToPlaylist: kgResponse
        ? kgAddFixture(async (request) => {
          actions.push(['add', request.data.listid, request.data.data[0].hash])
          return { data: kgResponse }
        })
        : (cookie, id, song) => add(cookie, id, song.hash),
    },
    '@/core/list': {
      addListMusics: async (id) => {
        actions.push(['add-local', id])
        if (replies[id] === false) throw new Error('local write failed')
      },
      removeListMusics: async (id, [songId]) => {
        actions.push(['remove-local', id, songId])
        if (failLocalRemove) throw new Error('local storage offline')
      },
    },
    '@/store/list/state': { allList: [{ id: 'local-source-list' }, { id: 'local-target-17' }, { id: 'local-target-18' }] },
    '@/lang': { useI18n: () => (key, data) => key + (data ? ':' + data.message : '') },
    '@/utils/data': { getPlaylistType: () => Promise.resolve('local'), savePlaylistType() {} },
    'react-native': { Text: 'Text', View: 'View' },
    '@/store/user/action.ts': {
      updateWySubscribedPlaylistTrackCount: (id, count) => actions.push(['count', id, count]),
    },
    '@/core/playlistTrackChanges': {
      publishPlaylistTrackChanges: (event) => {
        if (!event.added?.length && !event.removed?.length && !event.unconfirmed) return
        assert.equal(event.added[0], musicInfo)
        assert.equal(event.removed, undefined)
        actions.push(['publish', event.source, event.listId, event.likes])
      },
    },
    '@/utils/log': { log: { error() {} } },
  }
  const exports = {}
  runInNewContext(outputText, {
    Error,
    exports,
    requestAnimationFrame: (callback) => callback(),
    global: { state_event: {
      on: (event, listener) => { assert.equal(event, 'configUpdated'); listeners.add(listener) },
      off: (_event, listener) => listeners.delete(listener),
    } },
    require: (name) => {
      assert.ok(Object.hasOwn(mocks, name), 'Missing mock ' + name)
      return mocks[name]
    },
  })
  const render = () => {
    stateIndex = 0
    refIndex = 0
    const tree = exports.default({ onAdded: () => actions.push(['onAdded']) }, ref)
    mounted = true
    return tree.props.children
  }
  const selectPlatform = (next) => {
    const button = render().props.tabs.props.children[
      ['local', 'wy', 'tx', 'kg'].indexOf(next)
    ]
    button.props.onPress()
  }
  render()
  ref.current.show({ musicInfo, listId: fromListId, isMove })
  if (source !== 'local') selectPlatform(source)
  const choose = (target = listInfo) => render().props.children('').props.onPress(target)
  return {
    actions, musicInfo, fromListId, choose, selectPlatform,
    panel: () => render().props,
    toggleMulti: () => render().props.onToggleMulti(),
    confirm: () => render().props.onConfirm(),
    switchAccount: () => {
      currentVersion++
      for (const listener of listeners) listener(['common.tx_cookie'])
    },
  }
}

test('single add and move share the same confirmed write and matching event on each platform', async () => {
  for (const source of ['wy', 'tx', 'kg']) {
    const plain = modalFixture(source, { isMove: false })
    const move = modalFixture(source)
    await Promise.all([plain.choose(), move.choose()])
    const shared = [
      source === 'kg' ? ['add', 'fake-cookie', 17, 'fake-hash'] : ['add', '17', '42'],
      ['commit', true, source === 'kg' ? 'fake-hash' : '42', true],
      ...(source === 'wy' ? [['count', '17', 1]] : []),
      ['publish', source, '17', true],
    ]
    assert.deepEqual(plain.actions, [
      ...shared, ['onAdded'], ['toast', 'list_edit_action_tip_add_success'],
    ])
    assert.deepEqual(move.actions, [
      ...shared,
      ['remove-local', move.fromListId, move.musicInfo.id],
      ['onAdded'], ['toast', 'list_edit_action_tip_move_success'],
    ])
  }
})

test('a failed source removal keeps the target change and reports the partial success', async () => {
  const f = modalFixture('kg', { failLocalRemove: true })
  await f.choose()
  assert.deepEqual(f.actions, [
    ['add', 'fake-cookie', 17, 'fake-hash'],
    ['commit', true, 'fake-hash', true],
    ['publish', 'kg', '17', true],
    ['remove-local', f.fromListId, f.musicInfo.id],
    ['onAdded'],
    ['toast', 'list_edit_action_tip_add_success，remove_failed_colon:local storage offline'],
  ])
})

test('unconfirmed QQ additions and confirmed writes from a stale account do not remove the source', async () => {
  const refused = modalFixture('tx', { addResult: { success: true, confirmedIds: [] } })
  await refused.choose()
  assert.deepEqual(refused.actions, [
    ['add', '17', '42'], ['toast', 'list_edit_action_tip_move_failed'],
  ])

  for (const source of ['wy', 'tx', 'kg']) {
    const f = modalFixture(source, { switchDuringAdd: true })
    await f.choose()
    assert.equal(f.actions.length, 1)
    assert.equal(f.actions[0][0], 'add')
  }
})


test('cross-platform WY and KG moves reject colliding foreign IDs without changing plain add', async () => {
  for (const source of ['wy', 'kg']) {
    const move = modalFixture(source, { trackSource: 'tx' })
    await move.choose()
    assert.deepEqual(move.actions, [['toast', source + '_source_only']])

    const add = modalFixture(source, { trackSource: 'tx', isMove: false })
    await add.choose()
    assert.equal(add.actions[0][0], 'add')
    assert.ok(!add.actions.some(([action]) => action === 'remove-local'))
    assert.deepEqual(add.actions.at(-1), ['toast', 'list_edit_action_tip_add_success'])
  }
})


test('KG move requires a confirmed song receipt from the real SDK parser', async () => {
  for (const info of [
    undefined, [], [{}], [{ fileid: 0 }], [{ fileid: 876 }], [{ fileid: 876, hash: ' ' }],
    [{ fileid: 876, mixsongid: 42 }], [{ fileid: 17, hash: 'different' }],
  ]) {
    const kgResponse = { status: 1, data: { info } }
    const move = modalFixture('kg', { kgResponse })
    await move.choose()
    assert.deepEqual(move.actions, [
      ['add', 17, 'fake-hash'],
      ['toast', '酷狗未返回可确认的添加结果，已保留原歌曲，请手动刷新目标歌单查看'],
    ])

    // Plain add keeps its existing handling of provider-level success.
    const plain = modalFixture('kg', { isMove: false, kgResponse })
    await plain.choose()
    assert.deepEqual(plain.actions, [
      ['add', 17, 'fake-hash'],
      ['commit', true, 'fake-hash', true],
      ['publish', 'kg', '17', true],
      ['onAdded'],
      ['toast', 'list_edit_action_tip_add_success'],
    ])
  }

  const kgResponse = { status: 1, data: { info: [{ fileid: '876', hash: 'FAKE-HASH' }] } }
  const confirmed = modalFixture('kg', { kgResponse })
  await confirmed.choose()
  assert.deepEqual(confirmed.actions, [
    ['add', 17, 'fake-hash'],
    ['commit', true, 'fake-hash', true],
    ['publish', 'kg', '17', true],
    ['remove-local', confirmed.fromListId, confirmed.musicInfo.id],
    ['onAdded'],
    ['toast', 'list_edit_action_tip_move_success'],
  ])
})

test('KG plain add with a numeric fallback ID retains provider success', async () => {
  let requests = 0
  const add = kgAddFixture(async (request) => {
    requests++
    assert.equal(request.data.data[0].hash, 42)
    return { data: { status: 1 } }
  })
  const result = await add('userid=9; token=test', 17, { hash: 42, name: 'song' })
  assert.equal(requests, 1)
  assert.equal(result.success, true)
  assert.equal(result.song, null)
})


test('multi-target local move verifies all additions before one source removal', async () => {
  const f = modalFixture('local')
  f.toggleMulti()
  f.choose({ id: 'local-target-17' })
  f.choose({ id: 'local-target-18' })
  assert.equal(f.panel().selectedCount, 2)
  await f.confirm()
  assert.deepEqual(f.actions, [
    ['add-local', 'local-target-17'], ['add-local', 'local-target-18'],
    ['remove-local', f.fromListId, f.musicInfo.id],
    ['onAdded'], ['toast', 'list_edit_action_tip_move_success'],
  ])
})

test('multi-target online move preserves the local original on partial or total failure', async () => {
  for (const allFail of [false, true]) {
    const failed = { success: false, message: '目标拒绝添加' }
    const f = modalFixture('tx', { replies: allFail ? { 17: failed, 18: failed } : { 18: failed } })
    f.toggleMulti()
    f.choose({ id: 'tx__17' })
    f.choose({ id: 'tx__18' })
    await f.confirm()
    assert.equal(f.actions.filter(([kind]) => kind === 'add').length, 2)
    assert.equal(f.actions.filter(([kind]) => kind === 'publish').length, allFail ? 0 : 1)
    assert.equal(f.actions.filter(([kind]) => kind === 'onAdded').length, allFail ? 0 : 1)
    assert.ok(!f.actions.some(([kind]) => kind === 'remove-local'))
    assert.deepEqual(f.actions.filter(([kind]) => kind === 'toast'), [
      ['toast', allFail ? '目标拒绝添加' : '已添加到 1/2 个歌单，原曲保留'],
    ])
  }
})

test('single-song multi-selection drops stale targets on platform switch and account switch', async () => {
  const f = modalFixture('tx')
  f.toggleMulti()
  f.choose({ id: 'tx__17' })
  assert.equal(f.panel().selectedCount, 1)
  f.selectPlatform('local')
  assert.equal(f.panel().selectedCount, 0)
  await f.confirm()
  f.selectPlatform('tx')
  f.choose({ id: 'tx__18' })
  assert.equal(f.panel().selectedCount, 1)
  f.switchAccount()
  assert.equal(f.panel().selectedCount, 0)
  await f.confirm()
  assert.deepEqual(f.actions, [])
})


test('multi-target online move waits for the last confirmation before deleting once', async () => {
  let resolveLast
  const last = new Promise((resolve) => { resolveLast = resolve })
  const f = modalFixture('tx', { replies: { 18: last } })
  f.toggleMulti()
  f.choose({ id: 'tx__17' })
  f.choose({ id: 'tx__18' })
  const pending = f.confirm()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(f.actions.filter(([kind]) => kind === 'publish').length, 1)
  assert.equal(f.actions.filter(([kind]) => kind === 'remove-local').length, 0)
  resolveLast({ success: true, confirmedIds: ['42'], isLikedPlaylist: true })
  await pending
  assert.deepEqual(f.actions.slice(-4), [
    ['publish', 'tx', '18', true],
    ['remove-local', f.fromListId, f.musicInfo.id],
    ['onAdded'],
    ['toast', 'list_edit_action_tip_move_success'],
  ])
})
