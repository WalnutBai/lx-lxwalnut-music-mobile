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
  }[source]
  const add = async (...args) => {
    actions.push(['add', ...args])
    if (switchDuringAdd) currentVersion++
    return addResult ?? { success: true, confirmedIds: ['42'], isLikedPlaylist: true, song: { fileid: 1, hash: 'fake-hash' } }
  }

  const isCurrentPlaylistAccount = (account) => account.version === currentVersion
  const jsx = (type, props) => ({ type, props })
  const List = () => {}
  const states = [false, [], { musicInfo, listId: fromListId, isMove }, source, 0]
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
      capturePlaylistAccount: () => ({ source, cookie: kgResponse ? 'userid=9; token=test' : 'fake-cookie', version: currentVersion }),
      isCurrentPlaylistAccount,
    },
    react: {
      forwardRef: (render) => render,
      useState: () => [states.shift(), () => {}],
      useRef: () => ({ current: { setVisible() {} } }),
      useEffect: () => {},
      useMemo: (create) => create(),
      useImperativeHandle: () => {},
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
      removeListMusics: async (id, [songId]) => {
        actions.push(['remove-local', id, songId])
        if (failLocalRemove) throw new Error('local storage offline')
      },
    },
    '@/store/setting/state': {},
    '@/lang': { useI18n: () => (key, data) => key + (data ? ':' + data.message : '') },
    '@/utils/data': {},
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
    require: (name) => {
      assert.ok(Object.hasOwn(mocks, name), 'Missing mock ' + name)
      return mocks[name]
    },
  })
  const tree = exports.default({ onAdded: () => actions.push(['onAdded']) })
  const panel = tree.props.children
  assert.equal(panel.type, 'AddMusicPanelV2')
  assert.equal(typeof panel.props.onToggleMulti, isMove ? 'undefined' : 'function')
  const list = panel.props.children('')
  return { actions, musicInfo, fromListId, choose: () => list.props.onPress(listInfo) }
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
