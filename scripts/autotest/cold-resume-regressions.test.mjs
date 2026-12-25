import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const noop = () => {}
const asyncNoop = async () => {}
const flush = () => new Promise((resolve) => setImmediate(resolve))
const deferred = () => {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

function load(path, mocks, globals = {}, extra = '') {
  const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  const result = ts.transpileModule(source + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    reportDiagnostics: true,
  })
  assert.deepEqual(result.diagnostics, [])
  const exports = {}
  runInNewContext(result.outputText, {
    exports,
    require: (id) => {
      assert.ok(Object.hasOwn(mocks, id), 'Missing mock: ' + id)
      return mocks[id]
    },
    console: { log: noop, warn: noop, error: noop },
    setTimeout, clearTimeout, setImmediate,
    ...globals,
  }, { filename: path })
  return exports
}

function serviceHarness({ state = 2, initialize = asyncNoop, playback, dropsService = false, recover, getTrackId, finishNative = asyncNoop } = {}) {
  const nativeEvents = new EventEmitter()
  const devices = new EventEmitter()
  const events = new EventEmitter()
  let commands = ['play']
  let intent = state === 3
  let plays = 0
  let pauses = 0
  let nativePauses = 0
  let ended = 0
  const finishes = []
  const timers = new Map()
  let nextTimer = 0
  const song = { id: 'song', source: 'kw' }
  const player = {
    musicInfo: song, playMusicInfo: { musicInfo: song }, playQuality: '128k',
    progress: { nowPlayTime: 17, maxPlayTime: 100 },
  }
  const lx = {}
  const appEvent = Object.assign(events, {
    error: noop,
    playerError: () => events.emit('playerError'),
    playerPause: noop, pause: noop, playerEmptied: noop,
    playerEnded: () => { ended++ },
  })
  const stateEnum = { Playing: 3, Buffering: 6, Paused: 2 }
  const core = {
    getPlayIntent: () => intent,
    play: () => { plays++; intent = true },
    pause: async () => { pauses++; intent = false },
  }
  const log = { info: noop, warn: noop, error: noop }
  const service = load('src/plugins/player/service.ts', {
    '@/core/player/progress': { setMaxplayTime: noop, setNowPlayTime: noop },
    'react-native': {
      AppState: { currentState: 'background' }, DeviceEventEmitter: { addListener: devices.on.bind(devices) },
      NativeModules: { TrackPlayerModule: {
        takePendingPlaybackCommands: async () => commands.splice(0),
        finishPlaybackControl: async (keep) => {
          finishes.push(keep)
          await finishNative()
          return dropsService && !keep && !commands.length
        },
      } },
    },
    'react-native-track-player': {
      State: stateEnum, Event: new Proxy({}, { get: (_, key) => key }),
      getState: async () => state, addEventListener: nativeEvents.on.bind(nativeEvents),
      pause: async () => { nativePauses++ },
    },
    '@/store/player/state': player, './utils': {
      isTempId: () => false, isEmpty: () => /\/\/default(?:\/\/restorePlay)?$/.test(lx.playerTrackId),
      isRestoreTrackId: () => lx.playerTrackId?.endsWith('//default//restorePlay'),
    }, '@/core/common': {},
    './playList': { getCurrentTrackId: getTrackId }, '@/core/player/player': core, '@/core/desktopLyric': {},
    '@/store/setting/state': {}, '@/utils/nativeModules/musicWidget': { updateWidget: asyncNoop },
    '@/core/init/playback': playback ?? {
      initializePlayback: initialize, markExternalPlaybackControl: noop, invalidatePlaybackInitialization: noop,
      cancelPlaybackInitialization: noop,
    },
    '@/utils/log': { playerLog: log, log }, '@/plugins/storage': { getAllKeys: async () => [] },
    '@/core/music/utils': { isWyCloudMusic: () => false },
  }, {
    global: { lx, app_event: appEvent },
    setTimeout: (callback, ms) => { assert.equal(ms, 30000); timers.set(++nextTimer, callback); return nextTimer },
    clearTimeout: (id) => timers.delete(id),
  }).default

  if (recover) {
    load('src/core/init/player/playerEvent.ts', {
      '@/core/player/player': { ...core, retrySameSourceUrl: recover.refresh },
      '@/core/player/playerErrorHandler': { executeFailureStrategy: recover.fallback },
      '@/core/player/playStatus': { setStatusText: noop },
      '@/plugins/player': { getPosition: async () => 17, setResource: recover.setResource },
      '@/plugins/player/playList': { getCurrentTrack: async () => ({ url: 'expired' }) },
      'react-native-background-timer': { clearTimeout: noop },
      '@/store/player/state': player, '@/core/recommendStream': {},
      '@/core/player/progress': { setNowPlayTime: noop },
      '@/core/player/scrobble': {}, '@/core/player/failureGuard': {},
      '@/store/player/action': { setActualSource: (source) => { player.playMusicInfo.actualSource = source } },
    }, { global: { lx, app_event: appEvent } }).default()
  }
  return {
    start: service,
    queues: (incoming) => { commands.push(...incoming); devices.emit('track-player-control') },
    timeout: () => { for (const [id, cb] of [...timers]) { timers.delete(id); cb() } },
    error: () => nativeEvents.emit('PlaybackError', { message: 'expired stream' }),
    trackChanged: () => nativeEvents.emit('PlaybackTrackChanged', { track: 0 }),
    trackEvents: () => ({ nativePauses, ended }),
    result: () => ({ plays, pauses, finishes, intent }),
    isArmed: () => timers.size > 0,
    pending: () => commands.length,
  }
}

test('repeated external Play does not republish playback or pause it 30 seconds later', async () => {
  const h = serviceHarness({ state: 3 })
  await h.start()
  h.queues(['play', 'play'])
  await flush()
  assert.equal(h.isArmed(), false)
  h.timeout()
  await flush()
  assert.deepEqual(h.result(), { plays: 0, pauses: 0, finishes: [true, true], intent: true })
})

test('an initialization timeout drops the old command, but a later tap can play', async () => {
  const init = deferred()
  const h = serviceHarness({ initialize: () => init.promise })
  const old = h.start()
  await flush()
  assert.equal(h.isArmed(), true)
  h.timeout()
  await old
  init.resolve()
  await flush()
  assert.deepEqual(h.result(), { plays: 0, pauses: 0, finishes: [false], intent: false })
  h.queues(['play'])
  await flush()
  assert.equal(h.result().plays, 1)
})

test('a second Play already queued before a failed restore retries without a third tap', async () => {
  const firstRestore = deferred()
  let attempts = 0
  const h = serviceHarness({
    dropsService: true,
    initialize: async () => {
      if (++attempts === 1) {
        await firstRestore.promise
        throw new Error('saved playlist temporarily unavailable')
      }
    },
  })
  const first = h.start()
  await flush()
  assert.equal(attempts, 1)

  h.queues(['play'])
  assert.equal(h.pending(), 1)
  assert.equal(attempts, 1)
  firstRestore.resolve()
  await flush()

  assert.equal(attempts, 2)
  assert.equal(h.pending(), 0)
  assert.deepEqual(h.result(), { plays: 1, pauses: 0, finishes: [false], intent: true })
  assert.equal(h.isArmed(), true)
  h.queues(['pause'])
  await first
})

test('the cold headless task stays alive through timeout cleanup and the next Play retries', async () => {
  const cleanup = deferred()
  const h = serviceHarness({ dropsService: true, finishNative: () => cleanup.promise })
  let done = false
  const first = h.start({ externalControl: true }).then(() => { done = true })
  await flush()
  assert.equal(h.result().plays, 1)
  assert.equal(done, false, 'RN must keep driving the headless timer')
  assert.equal(h.isArmed(), true)

  h.timeout()
  await flush()
  assert.deepEqual(h.result(), { plays: 1, pauses: 1, finishes: [false], intent: false })
  assert.equal(done, false, 'the task must also wait for native cleanup')
  cleanup.resolve()
  await first

  const second = h.start({ externalControl: true })
  h.queues(['play'])
  await flush()
  assert.equal(h.result().plays, 2)
  assert.equal(h.isArmed(), true)
  h.queues(['pause'])
  await second
})

for (const delayedRead of ['playlist catalog', 'saved playlist', 'event registration']) {
  test(`a timed-out ${delayedRead} cannot overwrite the retry or register a second auto-next handler`, async () => {
    const pending = deferred()
    const entered = deferred()
    const oldSong = { id: 'old' }
    const newSong = { id: 'new' }
    const appEvent = new EventEmitter()
    const global = { lx: { playerStatus: { isInitialized: true } }, app_event: appEvent, state_event: new EventEmitter() }
    const constants = { LIST_IDS: { TEMP: 'temp' } }
    const applied = []
    const sources = []
    const catalogWrites = []
    const next = []
    let catalogReads = 0
    let savedReads = 0
    let songReads = 0
    let listenersRegistered = 0

    const lists = load('src/utils/listManage.ts', {
      '@/utils/data': {
        getUserLists: () => {
          if (++catalogReads === 1 && delayedRead === 'playlist catalog') {
            entered.resolve()
            return pending.promise
          }
          return [{ id: 'current-catalog' }]
        },
        getStoredListMusics: () => {
          if (++songReads === 1 && delayedRead === 'saved playlist') {
            entered.resolve()
            return pending.promise
          }
          return [newSong]
        },
      },
      '@/utils/common': {}, '@/config/constant': constants,
      '@/store/setting/state': { setting: {} },
    })
    const resumePolicy = load('src/core/init/player/resumePolicy.ts', {})
    const restore = load('src/core/init/player/playInfo.ts', {
      '@/utils/data': {
        getPlayInfo: async () => {
          const musicId = ++savedReads === 1 && delayedRead === 'saved playlist' ? 'old' : 'new'
          return { listId: 'saved', sourceListId: musicId, musicId, index: 0 }
        },
      },
      '@/core/list': lists,
      '@/core/player/player': {
        playList: async (listId, index) => {
          applied.push(lists.allMusicList.get(listId)[index].id)
          global.lx.restorePlayInfo = null
        },
      },
      '@/core/player/playInfo': { setPlaySourceListId: (id) => sources.push(id) },
      '@/config/constant.ts': constants, '@/store/list/action': {},
      '@/utils/bootLog': { bootLog: noop }, './resumePolicy': resumePolicy,
    }, { global }).default
    const initEndedHandler = load('src/core/init/player/player.ts', {
      '@/core/player/playedList': {},
      '@/core/recommendStream': { extendRecommendStreamIfNeeded: async () => true },
      '@/core/player/player': { playNext: (auto) => next.push(auto) },
      '@/core/player/playStatus': {}, '@/plugins/player': {}, '@/plugins/player/playList': {},
      '@/store/player/state': {},
    }, { global }).default
    const playback = load('src/core/init/playback.ts', {
      '@/core/sync/webdavReadiness': { markWebDAVLocalDataReady: noop },
      '@/core/common': { initSetting: async () => ({}) },
      '@/core/platformAccount': { initPlatformAccounts: asyncNoop },
      '@/core/list': {
        getUserLists: lists.getUserLists,
        setUserList: (userLists) => catalogWrites.push(userLists[0].id),
      },
      '@/core/apiSource': { setApiSource: noop }, '@/utils/musicSdk': { init: asyncNoop },
      '@/core/player/player': {}, '@/utils/bootLog': { bootLog: noop },
      './i18n': asyncNoop, './userApi': asyncNoop,
      './player': async (setting) => {
        listenersRegistered++
        if (delayedRead === 'event registration') {
          entered.resolve()
          await pending.promise
        }
        await initEndedHandler(setting)
      },
      './player/playInfo': restore,
    }, { global })
    const h = serviceHarness({ playback, dropsService: true })
    const first = h.start()
    await entered.promise
    h.timeout()
    await first
    assert.equal(global.lx.playerStatus.isInitialized, false)
    assert.equal(h.result().plays, 0)

    h.queues(['play'])
    await flush()
    if (delayedRead === 'event registration') {
      assert.equal(listenersRegistered, 1)
      assert.equal(h.result().plays, 0)
      pending.resolve()
      await flush()
    }
    assert.equal(h.result().plays, 1)
    assert.deepEqual(applied, ['new'])

    pending.resolve(delayedRead === 'playlist catalog' ? [{ id: 'stale-catalog' }] : [oldSong])
    await flush()
    assert.deepEqual(catalogWrites, ['current-catalog'])
    assert.deepEqual(applied, ['new'])
    assert.deepEqual(sources, ['new'])
    assert.equal(lists.userLists[0].id, 'current-catalog')
    assert.equal(lists.allMusicList.get('saved')[0].id, 'new')
    assert.equal(listenersRegistered, 1)
    assert.equal(appEvent.listenerCount('playerEnded'), 1)
    appEvent.emit('playerEnded')
    await flush()
    assert.deepEqual(next, [true])
  })
}

test('cold resume refreshes an expired stream with the original playhead and live intent', async () => {
  const calls = []
  const h = serviceHarness({ recover: {
    refresh: async (song, quality, id) => { calls.push([song.id, quality, id]); return 'fresh' },
    fallback: async () => assert.fail('a refreshed URL was available'),
    setResource: (song, url, position, shouldPlay) => calls.push([song.id, url, position, shouldPlay()]),
  } })
  void h.start()
  await flush()
  h.error()
  await flush()
  assert.deepEqual(calls, [['song', '128k', 'song'], ['song', 'fresh', 17, true]])
  assert.equal(h.result().pauses, 0)
})

test('cold resume uses an alternate source if the expired stream cannot be refreshed', async () => {
  const calls = []
  const h = serviceHarness({ recover: {
    refresh: async () => null,
    fallback: async (song, allowToggle, error, tried) => {
      assert.equal(song.id, 'song')
      assert.equal(allowToggle, true)
      assert.equal(tried.has('expired'), true)
      return { musicInfo: { id: 'backup' }, actualSource: 'kg', url: 'alternate', index: 0 }
    },
    setResource: (song, url, position, shouldPlay) => calls.push([song.id, url, position, shouldPlay()]),
  } })
  void h.start()
  await flush()
  h.error()
  await flush()
  assert.deepEqual(calls, [['backup', 'alternate', 17, true]])
  assert.equal(h.result().pauses, 0)
})

test('late URL refresh does not play after a subsequent external Pause', async () => {
  const pending = deferred()
  let called = false
  const h = serviceHarness({ recover: {
    refresh: () => { called = true; return pending.promise },
    fallback: async () => assert.fail('a pause should cancel recovery'),
    setResource: () => assert.fail('a late refresh must not queue the track'),
  } })
  void h.start()
  await flush()
  h.error()
  await flush()
  assert.equal(called, true)
  h.queues(['pause'])
  await flush()
  pending.resolve('fresh')
  await flush()
  assert.equal(h.result().intent, false)
})

test('the restored placeholder does not emit end-of-song or pause a newly requested Play', async () => {
  let trackId = 'song__//1__//default//restorePlay'
  const h = serviceHarness({ getTrackId: async () => trackId })
  void h.start()
  await flush()
  h.trackChanged()
  await flush()
  assert.deepEqual(h.trackEvents(), { nativePauses: 0, ended: 0 })
  trackId = 'song__//2__//default'
  h.trackChanged()
  await flush()
  assert.deepEqual(h.trackEvents(), { nativePauses: 1, ended: 1 })
})

test('explicitly picking the paused song reuses its URL and a later Pause can cancel it', async () => {
  const song = { id: 'song', source: 'local' }
  const player = { playMusicInfo: { musicInfo: song }, playInfo: {}, playQuality: '128k' }
  const queued = []
  const playerMocks = {
    '@/core/init/playback': {}, './progress': {}, '@/plugins/player': {
      isInitialized: () => true, setPause: asyncNoop,
      setResource: (music, url, time, shouldPlay) => queued.push({ music, url, time, shouldPlay }),
    },
    '@/core/player/playStatus': { setStatusText: noop }, '@/store/player/state': player,
    '@/store/player/action': {}, '@/store/setting/state': { setting: {} },
    '@/core/player/playInfo': { getList: () => [song], setPlayListId: noop, setPlayMusicInfo: noop },
    '@/core/list': {}, '@/config/constant': {}, '@/core/dislikeList': {}, '@/core/player/playedList': { clearPlayedList: noop },
    '@/core/player/tempPlayList': { clearTempPlayeList: noop },
    '@/core/music': { getLyricInfo: () => new Promise(noop) },
    '@/core/music/utils': { getPreferredQuality: () => '128k' },
    '@/utils/debugLog': { getLogFilter: () => false }, '@/core/music/urlValidator': {},
    './playerErrorHandler': {}, '@/utils/common': {}, './utils': {}, '@/core/oneDrive/utils': {},
    './preload': {}, './offlineUrlMap': {}, '@/plugins/player/utils': {}, '@/utils/log': {},
    'react-native-background-timer': {}, '@/utils/tools': {},
    '@/core/xiaomusic/xiaoaiCast': { isCastActive: () => false },
  }
  const core = load('src/core/player/player.ts', playerMocks, { global: { lx: {} } },
    "\nexport const seedReplay = () => { lastResolvedMusicId = 'song'; lastResolvedUrl = 'cached' }")
  core.seedReplay()
  await core.pause()
  await core.playList('list', 0)
  assert.equal(queued.length, 1)
  assert.equal(queued[0].url, 'cached')
  assert.equal(queued[0].time, 0)
  assert.equal(queued[0].shouldPlay(), true)
  await core.pause()
  assert.equal(queued[0].shouldPlay(), false)
  const replay = core.playList('list', 0)
  await core.pause()
  await replay
  assert.equal(queued[1].shouldPlay(), false)
})

test('cold external restore prepares the saved song without playing the placeholder', async () => {
  const song = { id: 'song', source: 'local' }
  const player = { playMusicInfo: { musicInfo: song }, playInfo: {}, playQuality: '128k' }
  const calls = []
  const trackInfo = { id: song.id }
  player.musicInfo = trackInfo
  const playerMocks = {
    '@/core/init/playback': { isExternalPlaybackControl: () => true },
    './progress': { setProgress: (...args) => calls.push(['progress', ...args]) }, '@/plugins/player': {
      isInitialized: () => true, setPause: asyncNoop,
      initTrackInfo: async (song, info) => { calls.push(['placeholder', song, info]) },
      setPlay: () => assert.fail('restore must not start playback'),
    },
    '@/core/player/playStatus': { setStatusText: noop }, '@/store/player/state': player,
    '@/store/player/action': {}, '@/store/setting/state': { setting: {} },
    '@/core/player/playInfo': { getList: () => [song], setPlayListId: noop, setPlayMusicInfo: noop },
    '@/core/list': {}, '@/config/constant': {}, '@/core/dislikeList': {}, '@/core/player/playedList': { clearPlayedList: noop },
    '@/core/player/tempPlayList': { clearTempPlayeList: noop },
    '@/core/music': { getLyricInfo: () => new Promise(noop), getPicPath: () => new Promise(noop) },
    '@/core/music/utils': { getPreferredQuality: () => '128k' },
    '@/utils/debugLog': { getLogFilter: () => false }, '@/core/music/urlValidator': {},
    './playerErrorHandler': {}, '@/utils/common': {}, './utils': {}, '@/core/oneDrive/utils': {},
    './preload': {}, './offlineUrlMap': {}, '@/plugins/player/utils': {}, '@/utils/log': {},
    'react-native-background-timer': {}, '@/utils/tools': {},
    '@/core/xiaomusic/xiaoaiCast': { isCastActive: () => false },
  }
  const lx = { restorePlayInfo: { time: 17, maxTime: 100 } }
  const core = load('src/core/player/player.ts', playerMocks, { global: { lx } })
  await core.playList('list', 0)
  assert.deepEqual(calls, [['progress', 17, 100], ['placeholder', song, trackInfo]])
  assert.equal(core.getPlayIntent(), false)
  assert.equal(lx.restorePlayInfo, null)
})

function appLaunchHarness({ initHome, prepare = asyncNoop, onError = (error) => assert.fail(error.message) } = {}) {
  let launch
  let roots = 0
  let preparations = 0
  let homesInitialized = 0
  const global = { lx: {} }
  const Navigation = {
    events: () => ({
      registerAppLaunchedListener: (handler) => { launch = handler },
      registerScreenPoppedListener: () => ({ remove: noop }),
    }),
    setDefaultOptions: noop,
  }
  const launchModule = load('src/navigation/regLaunchedEvent.ts', { 'react-native-navigation': { Navigation } })
  const navigation = load('src/navigation/index.ts', {
    'react-native-navigation': { Navigation }, './screenNames': {},
    './navigation': { pushHomeScreen: async () => { roots++ } },
    './registerScreens': noop, '@/store/common/action': { resetComponentIds: noop },
    './regLaunchedEvent': launchModule, '@/utils/debugLog': { initLogFilter: asyncNoop },
    '@/utils/landscape': { shouldLockLandscape: () => false },
    '@/config/constant': { COMPONENT_IDS: { visualizer: 'visualizer' } },
    '@/utils/nativeModules/utils': { setScreenOrientation: noop },
    '@/store/setting/state': { setting: {} }, '@/store/common/state': { componentIds: [] },
    './utils': {}, './event': {}, './hooks': {},
  })
  load('src/app.ts', {
    '@/utils/errorHandle': {}, '@/utils/log': { init: noop },
    '@/utils/bootLog': { bootLog: noop, getBootLog: () => '' },
    '@/utils/skiaWarmup': { warmupSkia: noop }, '@/config/globalData': {},
    '@/utils/data': { getFontSize: async () => 1 }, './utils/nativeModules/utils': { exitApp: noop },
    './utils/windowSizeTools': { windowSizeTools: { init: async () => { preparations++; await prepare() } } },
    './navigation/regLaunchedEvent': launchModule,
    './utils/tools': { tipDialog: onError },
    '@/navigation': navigation,
    '@/core/init': async () => {
      homesInitialized++
      return initHome ? initHome() : { handlePushedHomeScreen: noop, retryPlayback: false }
    },
  }, { __DEV__: false, global, setTimeout: noop })
  return {
    launch: async () => { launch(); await flush(); await flush() },
    stats: () => [roots, preparations, homesInitialized],
  }
}

test('three Activity launch events in one JS process each set the home root once', async () => {
  const app = appLaunchHarness()
  for (let i = 1; i <= 3; i++) {
    await app.launch()
    assert.deepEqual(app.stats(), [i, 1, 1])
  }
})

function homePlaybackHarness(restorePlayInfo) {
  let playerInit = 0
  let autoPlays = 0
  let themes = 0
  const uiCalls = []
  const setting = { 'player.startupAutoPlay': true }
  const global = { lx: { fontSize: 1 } }
  const bootMessages = []
  const initPlayback = load('src/core/init/playback.ts', {
    '@/core/sync/webdavReadiness': { markWebDAVLocalDataReady: noop },
    '@/core/common': { initSetting: async () => setting },
    '@/core/platformAccount': { initPlatformAccounts: asyncNoop },
    '@/core/list': { getUserLists: asyncNoop, setUserList: noop },
    '@/core/apiSource': { setApiSource: noop }, '@/utils/musicSdk': { init: asyncNoop },
    '@/core/player/player': { play: () => { autoPlays++ } },
    '@/utils/bootLog': { bootLog: (message) => bootMessages.push(message) },
    './i18n': asyncNoop, './userApi': asyncNoop,
    './player': async () => { playerInit++ }, './player/playInfo': restorePlayInfo,
  }, { global })
  const { default: initHome } = load('src/core/init/index.ts', {
    './playback': initPlayback, 'react-native': { StatusBar: {} }, '@/core/common': {},
    '@/navigation': { showPactModal: noop }, './theme': async () => { themes++ }, './dataInit': asyncNoop,
    './sync': asyncNoop, '@/core/sync/webdavSync': {triggerHomeWebDAVSync: asyncNoop},
    '@/core/platformAccount': {waitForStartupCookieSync: asyncNoop}, './common': asyncNoop, './uiMode': async () => { uiCalls.push('uiMode') }, './deeplink': {},
    '@/store/common/action': { setFontSize: noop },
    '@/store/setting/state': { setting },
    '@/core/version': { loadCustomVersion: asyncNoop, checkUpdate: asyncNoop },
    '@/core/announcement': {}, '@/utils/androidVersion': {},
    '@/utils/bootLog': { bootLog: noop }, '@/utils/tools': { cheatTip: asyncNoop },
    '@/core/networkLyric': { init: noop }, '@/utils/log': {},
    '@/config/migrate': { fixCorruptedSourceFields: asyncNoop },
    'react-native-navigation': { Navigation: { setDefaultOptions: ({ layout }) => uiCalls.push(layout.orientation.join(',')) } },
    '@/utils/landscape': { applyLandscapeOrientation: () => uiCalls.push('orientation'), shouldLockLandscape: () => true },
    '@/core/xiaomusic/xiaomiPlaylistService': { initPlayMode: () => uiCalls.push('xiaomi') },
    '@/core/xiaomusic/xiaoaiCast': { initCast: () => uiCalls.push('xiaoai') },
  }, { global, setTimeout: noop })
  return { initPlayback, initHome, bootMessages, uiCalls, stats: () => [playerInit, themes, autoPlays] }
}

test('only the foreground initialization applies the private orientation and XiaoAI setup', async () => {
  const playback = homePlaybackHarness(async () => true)
  await playback.initPlayback.initializePlayback()
  assert.deepEqual(playback.uiCalls, [])
  await playback.initHome()
  assert.deepEqual(playback.uiCalls, ['uiMode', 'orientation', 'landscape', 'xiaomi', 'xiaoai'])
  await playback.initHome()
  assert.equal(playback.uiCalls.length, 5)
})

for (const method of ['add', 'skip']) {
  test(`a first native ${method} failure still opens Home; another Activity restores playback once`, async () => {
    const error = new Error(`TrackPlayer.${method} failed`)
    const { player, song, queue } = restoreTrackHarness({ failOnce: method, error })
    const playback = homePlaybackHarness(async () => {
      await player.initTrackInfo(song, song)
      return true
    })
    const app = appLaunchHarness({ initHome: playback.initHome })

    await app.launch()
    assert.deepEqual(app.stats(), [1, 1, 1])
    assert.deepEqual(playback.stats(), [1, 1, 0])
    assert.match(playback.bootMessages[0], /Saved playback restore failed/)

    await app.launch()
    await app.launch()
    assert.deepEqual(app.stats(), [3, 1, 2])
    assert.deepEqual(playback.stats(), [1, 1, 1])
    assert.equal(queue.length, 1)
  })
}

test('a background playback caller still receives the native restore error and can retry', async () => {
  const error = new Error('TrackPlayer.add failed')
  const { player, song } = restoreTrackHarness({ failOnce: 'add', error })
  const playback = homePlaybackHarness(async () => {
    await player.initTrackInfo(song, song)
    return true
  })
  await assert.rejects(playback.initPlayback.initializePlayback(), (failure) => failure === error)
  assert.equal((await playback.initPlayback.initializePlayback()).restored, true)
})

for (const stage of ['UI preparation', 'Home initialization']) {
  test(`a rejected ${stage} is not cached across Activity launches`, async () => {
    const errors = []
    let attempts = 0
    const tryOnce = () => {
      if (++attempts === 1) throw new Error('transient UI failure')
    }
    const app = appLaunchHarness({
      prepare: async () => { if (stage === 'UI preparation') tryOnce() },
      initHome: async () => {
        if (stage === 'Home initialization') tryOnce()
        return { handlePushedHomeScreen: noop, retryPlayback: false }
      },
      onError: async ({ message }) => { errors.push(message) },
    })
    await app.launch()
    assert.equal(app.stats()[0], 0)
    await app.launch()
    await app.launch()
    assert.equal(app.stats()[0], 2)
    assert.equal(errors.length, 1)
    assert.match(errors[0], /transient UI failure/)
    assert.equal(attempts, 2)
  })
}


async function simulateFirstPlaying(trackId, currentState = 3) {
  const nativeEvents = new EventEmitter()
  const appEvent = new EventEmitter()
  for (const event of ['playerPlaying', 'play', 'playerPause', 'pause']) {
    appEvent[event] = () => appEvent.emit(event)
  }

  const trackRead = deferred()
  const song = { id: 'song', name: 'Song' }
  const player = { musicInfo: song, playMusicInfo: { musicInfo: song }, isPlay: false }
  const global = { lx: { playerTrackId: '', gettingUrlId: '' }, app_event: appEvent }
  const published = []

  appEvent.on('play', () => { player.isPlay = true })
  load('src/core/init/player/playStatus.ts', {
    '@/store/player/state': player,
    '@/plugins/player': { updateMetaData: async (info, playing) => published.push([info.name, playing]) },
  }, { global }).default()

  const service = load('src/plugins/player/service.ts', {
    '@/core/player/progress': { setMaxplayTime: noop, setNowPlayTime: noop },
    'react-native': {
      NativeModules: { TrackPlayerModule: { takePendingPlaybackCommands: async () => [] } },
      DeviceEventEmitter: { addListener: noop },
    },
    'react-native-track-player': {
      State: { Playing: 3, Buffering: 6 },
      Event: new Proxy({}, { get: (_, key) => key }),
      addEventListener: nativeEvents.on.bind(nativeEvents),
      getPosition: async () => 17,
      getDuration: async () => 80,
      getBufferedPosition: async () => 30,
      getState: async () => currentState,
    },
    './utils': {
      isTempId: (id = global.lx.playerTrackId) => !id || id.endsWith('//default'),
      isEmpty: () => !global.lx.playerTrackId,
      isRestoreTrackId: () => false,
    },
    './playList': { getCurrentTrackId: () => trackRead.promise },
    '@/store/player/state': player, '@/core/music/utils': { isWyCloudMusic: () => false },
    '@/core/common': {}, '@/core/player/player': {}, '@/core/desktopLyric': {},
    '@/store/setting/state': {}, '@/utils/nativeModules/musicWidget': {},
    '@/core/init/playback': {}, '@/utils/log': {}, '@/plugins/storage': {},
  }, { global }).default
  await service()
  nativeEvents.emit('PlaybackTrackChanged', { track: 0 })
  nativeEvents.emit('PlaybackState', { state: 3 })
  await flush()
  trackRead.resolve(trackId)
  await flush()
  return { playing: player.isPlay, published }
}

test('first cold Playing publishes app state and system metadata even if track-change lookup is late', async () => {
  assert.deepEqual(await simulateFirstPlaying('song__//seed__//file:///song'), {
    playing: true, published: [['Song', true]],
  })
})

test('a delayed Playing event does not publish after the live player pauses', async () => {
  assert.deepEqual(await simulateFirstPlaying('song__//seed__//file:///song', 2), {
    playing: false, published: [],
  })
})

test('song details and late duration are published together without substituting notification lyrics', async () => {
  let seconds = -1
  const song = { id: 'song', name: 'Song', singer: 'Artist', album: 'Album' }
  const global = { lx: { playerTrackId: 'song__//seed__//song' } }
  const timeouts = new Map()
  const metadata = []
  let timerId = 0
  let nextDuration
  const getDuration = () => nextDuration?.promise ?? Promise.resolve(seconds)
  const player = load('src/plugins/player/playList.ts', {
    'react-native-track-player': {
      getState: async () => 3, State: { Playing: 3 }, getDuration,
      updateNowPlayingMetadata: async (info, playing) => metadata.push([{
        title: info.title, artist: info.artist, album: info.album, duration: info.duration,
        notificationTitle: info.notificationTitle,
      }, playing]),
    },
    '@/utils/nativeModules/musicWidget': { updateWidget: asyncNoop },
    'react-native-background-timer': {
      setTimeout: (fn) => { const id = ++timerId; timeouts.set(id, fn); return id },
      clearTimeout: (id) => timeouts.delete(id),
      setInterval: () => ++timerId, clearInterval: noop,
    },
    '@/config': {}, 'react-native-quick-base64': {}, '@/store/setting/state': {},
    '@/store/player/state': { musicInfo: song, lastLyric: 'Lyric' }, '@/core/webdavMusic/logger': {},
    './utils': { getPosition: async () => 17, getDuration, isRestoreTrackId: () => false },
  }, { global }, '\nexport { syncWidgetNow }')
  player.delayUpdateMusicInfo(song, 'Lyric')
  await flush()
  const songMetadata = { title: 'Song', artist: 'Artist', album: 'Album', notificationTitle: 'Lyric' }
  assert.deepEqual(metadata, [[{ ...songMetadata, duration: 0 }, true]])
  for (const fn of timeouts.values()) fn()
  timeouts.clear()
  seconds = 86
  await player.syncWidgetNow()
  await flush()
  assert.deepEqual(metadata, [
    [{ ...songMetadata, duration: 0 }, true],
    [{ ...songMetadata, duration: 86 }, true],
  ])

  nextDuration = deferred()
  const stale = player.syncWidgetNow()
  global.lx.playerTrackId = 'new__//seed__//song'
  nextDuration.resolve(92)
  await stale
  await flush()
  assert.deepEqual(metadata, [
    [{ ...songMetadata, duration: 0 }, true],
    [{ ...songMetadata, duration: 86 }, true],
  ])
})

function restoreTrackHarness({ failOnce, error } = {}) {
  const song = { id: 'song', name: 'Song', singer: 'Artist', meta: {} }
  const global = { lx: {} }
  const queue = []
  const calls = []
  const player = load('src/plugins/player/playList.ts', {
    'react-native-track-player': {
      add: async (tracks) => {
        if (failOnce === 'add') { failOnce = undefined; throw error }
        queue.push(...tracks)
      },
      getQueue: async () => queue,
      skip: async (index) => {
        if (failOnce === 'skip') { failOnce = undefined; throw error }
        calls.push(['skip', index])
      },
      play: () => assert.fail('must not play the placeholder'),
      getState: async () => 2, State: { Playing: 3 },
      getDuration: async () => 1,
      updateNowPlayingMetadata: async (info, playing) => calls.push(['metadata', info.title, info.duration, playing]),
    },
    '@/utils/nativeModules/musicWidget': { updateWidget: asyncNoop },
    'react-native-background-timer': { setTimeout: noop, clearTimeout: noop },
    '@/config': { defaultUrl: 'asset:///silent.mp3' }, 'react-native-quick-base64': {},
    '@/store/setting/state': {}, '@/store/player/state': { musicInfo: song }, '@/core/webdavMusic/logger': {},
    './utils': {
      getPosition: async () => 0, getDuration: async () => 1,
      isRestoreTrackId: (id) => id?.endsWith('//default//restorePlay'),
    },
  }, { global })
  return { player, song, queue, calls, global }
}

test('initTrackInfo publishes the saved title, not the silent asset duration', async () => {
  const { player, song, queue, calls, global } = restoreTrackHarness()
  await player.initTrackInfo(song, song)
  await flush()
  assert.equal(queue.length, 1)
  assert.equal(queue[0].url, 'asset:///silent.mp3')
  assert.match(global.lx.playerTrackId, /default\/\/restorePlay$/)
  assert.deepEqual(calls, [['skip', 0], ['metadata', 'Song', 0, false]])
})

test('Bluetooth lyric updates forward JS duration only for a real track', async () => {
  const calls = []
  const global = { lx: { playerTrackId: 'song__//seed__//default//restorePlay' } }
  const player = load('src/plugins/player/utils.ts', {
    'react-native-track-player': {
      State: {}, Capability: {}, Event: {}, RepeatMode: {},
      updateNowPlayingTitles: async (...args) => calls.push(args),
    },
    'react-native-background-timer': {}, './playList': {}, './hook': {},
    '@/utils/fs': {}, '@/utils/tools': {}, '@/store/setting/state': {},
  }, { global })
  await player.updateNowPlayingTitles(40000, 'Saved Song', 'Artist', 'Album')
  global.lx.playerTrackId = 'song__//seed__//default'
  await player.updateNowPlayingTitles(40000, 'Saved Song', 'Artist', 'Album')
  global.lx.playerTrackId = 'song__//seed__//file:///song'
  await player.updateNowPlayingTitles(86000, 'Lyric', 'Artist', 'Album')
  assert.deepEqual(calls, [
    [0, 'Saved Song', 'Artist', 'Album'],
    [0, 'Saved Song', 'Artist', 'Album'],
    [86000, 'Lyric', 'Artist', 'Album'],
  ])
})

test('changing songs while Playing still requests a full system metadata update', () => {
  const appEvent = new EventEmitter()
  const musicInfo = { id: 'song-a', name: 'Song A' }
  const player = { musicInfo, playMusicInfo: { musicInfo }, isPlay: true }
  const publications = []
  load('src/core/init/player/playStatus.ts', {
    '@/store/player/state': player,
    '@/plugins/player': { updateMetaData: (info, playing, lyric, force) => {
      publications.push([info.id, playing, force])
    } },
  }, { global: { app_event: appEvent } }).default()

  appEvent.emit('play')
  appEvent.emit('play')
  Object.assign(musicInfo, { id: 'song-b', name: 'Song B' })
  appEvent.emit('play')
  appEvent.emit('play')
  assert.deepEqual(publications, [['song-a', true, true], ['song-b', true, true]])
})

test('an old metadata request cannot publish after selection changes during duration read', async () => {
  const duration = deferred()
  const musicInfo = { id: 'song-a', name: 'Song A', pic: 'file:///a.jpg' }
  const global = { lx: { playerTrackId: 'song-a__//seed__//file:///a.mp3' } }
  const publications = []
  const player = load('src/plugins/player/playList.ts', {
    'react-native-track-player': {
      getState: async () => 3, State: { Playing: 3 }, getDuration: () => duration.promise,
      updateNowPlayingMetadata: async (info) => publications.push(info.title),
    },
    '@/utils/nativeModules/musicWidget': { updateWidget: asyncNoop },
    'react-native-background-timer': { setTimeout: noop, clearTimeout: noop, setInterval: noop },
    '@/config': {}, 'react-native-quick-base64': {}, '@/store/setting/state': {},
    '@/store/player/state': { musicInfo }, '@/core/webdavMusic/logger': {},
    './utils': { getPosition: async () => 17, getDuration: async () => 80, isRestoreTrackId: () => false },
  }, { global })
  player.delayUpdateMusicInfo(musicInfo)
  await flush()
  // The real store mutates this object in place before native TrackChanged arrives.
  Object.assign(musicInfo, { id: 'song-b', name: 'Song B', pic: null })
  duration.resolve(80)
  await flush()
  assert.deepEqual(publications, [])
})

test('equal-length tracks replace the session title and clear the previous cover without a pause', async () => {
  const musicInfo = { id: 'song-a', name: 'Song A', pic: 'file:///a.jpg' }
  const store = { musicInfo, playMusicInfo: { musicInfo }, isPlay: true }
  const appEvent = new EventEmitter()
  const global = { lx: { playerTrackId: 'a__//seed__//file:///a.mp3' }, app_event: appEvent }
  let active = 0
  const callbacks = []
  const publications = []
  const player = load('src/plugins/player/playList.ts', {
    'react-native-track-player': {
      getState: async () => 3, State: { Playing: 3 }, getDuration: async () => 80,
      getCurrentTrack: async () => active,
      updateNowPlayingMetadata: async ({ title, artwork, duration }) => publications.push([title, artwork, duration]),
    },
    '@/utils/nativeModules/musicWidget': { updateWidget: asyncNoop },
    'react-native-background-timer': {
      setTimeout: (fn) => { callbacks.push(fn); return callbacks.length },
      clearTimeout: noop, setInterval: noop, clearInterval: noop,
    },
    '@/config': {}, 'react-native-quick-base64': {}, '@/store/setting/state': {},
    '@/store/player/state': store, '@/core/webdavMusic/logger': {},
    './utils': { getPosition: async () => 17, getDuration: async () => 80, isRestoreTrackId: () => false },
  }, { global }, '\nexport const seed = (...tracks) => list.push(...tracks)')
  player.seed({ id: global.lx.playerTrackId }, { id: 'b__//seed__//file:///b.mp3' })
  load('src/core/init/player/playStatus.ts', {
    '@/store/player/state': store, '@/plugins/player': player,
  }, { global }).default()
  appEvent.emit('play')
  await flush()
  for (const callback of callbacks.splice(0)) callback()
  active = 1
  global.lx.playerTrackId = 'b__//seed__//file:///b.mp3'
  Object.assign(musicInfo, { id: 'song-b', name: 'Song B', pic: null })
  appEvent.emit('play')
  await flush()
  assert.deepEqual(publications, [['Song A', 'file:///a.jpg', 80], ['Song B', undefined, 80]])
})
