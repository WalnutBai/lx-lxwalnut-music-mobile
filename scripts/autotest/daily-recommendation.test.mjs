import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'
import ts from 'typescript'

const load = (file, dependencies = {}, globals = {}) => {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  })
  runInNewContext(outputText, {
    ...globals,
    module,
    exports: module.exports,
    require(name) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`)
      return dependencies[name]
    },
  }, { filename: file })
  return module.exports
}

const parse = load('src/utils/musicSdk/tx/qqCookie.ts', { 'node-forge': {} })
const { sanitizeCookie } = load('src/utils/cookie.ts')
const deferred = () => {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}
const song = { id: 'only-song' }
const standardDailyList = { info: { name: '每日 30 首' }, list: [song] }

const harness = ({ discover, detail, wy, kg } = {}) => {
  let now = new Date(2026, 11, 15, 19)
  let accountVersion = 0
  const setting = {
    'common.tx_cookie': 'uin=123; qqmusic_key=fake',
    'common.wy_cookie': 'uid=456; MUSIC_U=fake',
    'common.kg_cookie': '',
  }
  const listeners = []
  const state_event = {
    on(event, callback) {
      assert.equal(event, 'configUpdated')
      listeners.push(callback)
    },
  }
  const counts = { discover: 0, details: [], wy: 0, kg: 0 }
  const api = load('src/core/dailyRecommendation.ts', {
    'react-native-quick-md5': { stringMd5: (value) => createHash('md5').update(value).digest('hex') },
    '@/store/setting/state': { setting },
    '@/utils': { normalizeOnlineMusicInfo: (list) => list },
    '@/utils/cookie': { sanitizeCookie },
    '@/utils/musicSdk/tx/dailyRec': { findDailyPlaylistCardId: () => {
      counts.discover++
      return discover?.() ?? Promise.resolve(['111111'])
    } },
    '@/utils/musicSdk/tx/songList': { getListDetail: (id, page) => {
      assert.equal(typeof id, 'string')
      assert.equal(page, 1)
      counts.details.push(id)
      return detail?.(id) ?? Promise.resolve(standardDailyList)
    } },
    '@/utils/musicSdk/tx/qqCookie': parse,
    '@/utils/musicSdk/tx/qqSessionAccess': { captureQQSession: () => ({ accountVersion }) },
    '@/utils/musicSdk/wy/dailyRec': { getList: (cookie) => {
      counts.wy++
      return wy?.(cookie) ?? Promise.resolve({ list: [song] })
    } },
    '@/utils/musicSdk/kg/dailyRec': { getRecommendSongs: () => {
      counts.kg++
      return kg?.() ?? Promise.resolve([song])
    } },
  }, {
    global: { state_event },
    Date: class extends Date { constructor() { super(now) } },
  })
  const setCookie = (platform, newCookie, { rotate = false } = {}) => {
    const key = `common.${platform}_cookie`
    setting[key] = newCookie
    if (platform === 'tx' && !rotate) accountVersion++
    for (const listener of listeners) listener([key])
  }
  return { ...api, counts, setCookie, nextDay: () => { now = new Date(2026, 11, 16, 0) } }
}

test('QQ candidate discovery prioritizes explicit dissids across cards, filters and deduplicates IDs', async () => {
  const requestBody = {
    code: 0,
    req_0: { code: 0, data: { v_shelf: [{ v_niche: [{ v_card: [
      { title: '每日30首', id: '111111', dissid: '222222', extra: { id: '222222', dissid: '333333' } },
      { title: '每日 30 首', id: '444444', jump_info: { dissid: '222222' }, extra: { dissid: 'not-numeric' } },
      { title: '排行榜', dissid: '555555' },
    ] }] }] } },
  }
  const sdk = load('src/utils/musicSdk/tx/dailyRec.js', {
    '../../request': { httpFetch: () => ({ promise: Promise.resolve({ body: requestBody }) }) },
    '@/store/setting/state': { setting: { 'common.tx_cookie': 'uin=123; skey=fake' } },
    '../../index': {},
    '@/utils/musicSdk/utils': {},
    './qqCookie': parse,
    './qqSessionAccess': { captureQQSession: () => ({}), withQQBusinessAuth: (_, __, run) => run('fake') },
    './songList': {},
    './utils/crypto': {},
    './login': { parseQQCookieCredential: parse.parseQQCookieCredential },
    '@/utils/log': { txLog: { warn() {} } },
  }).default
  assert.deepEqual(Array.from(await sdk.findDailyPlaylistCardId()), ['222222', '333333', '111111', '444444'])
})

test('QQ preload fetches only IDs; concurrent demand shares detail with ordered mismatch and failure fallback', async () => {
  const h = harness({
    discover: async () => ['111111', '222222', '333333', '444444'],
    detail: async (id) => {
      if (id === '111111') return { info: { name: '一个无关歌单' }, list: [{ id: 'wrong' }] }
      if (id === '222222') throw new Error('detail failed')
      return standardDailyList
    },
  })
  const preload = h.preloadDailyRecommendation('tx')
  assert.equal(h.preloadDailyRecommendation('tx', { force: true }), preload)
  assert.equal((await preload).songs.length, 0)
  assert.deepEqual(h.counts.details, [])
  const daily = h.getDailyRecommendation('tx')
  assert.equal(h.getDailyRecommendation('tx'), daily)
  const result = await daily
  assert.equal(result.id, '333333')
  assert.deepEqual(h.counts.details, ['111111', '222222', '333333'])
  assert.equal((await h.getDailyRecommendation('tx')).songs[0], song)
  assert.equal(h.counts.discover, 1)
})

test('empty QQ candidates do not call detail, and same-account rotation does not expire cache', async () => {
  const h = harness({ discover: async () => [] })
  assert.equal((await h.getDailyRecommendation('tx')).songs.length, 0)
  const before = h.getRecommendationAccountKey('tx')
  const session = h.getRecommendationSessionKey('tx')
  h.setCookie('tx', 'uin=123; qqmusic_key=rotated', { rotate: true })
  assert.equal(h.getRecommendationAccountKey('tx'), before)
  assert.equal(h.getRecommendationSessionKey('tx'), session)
  assert.equal((await h.getDailyRecommendation('tx')).songs.length, 0)
  assert.equal(h.counts.discover, 1)
  assert.deepEqual(h.counts.details, [])
  h.nextDay()
  await h.getDailyRecommendation('tx')
  assert.equal(h.counts.discover, 2)
})

test('old QQ details and WY flights cannot survive account changes, even A→B→A', async () => {
  const qq = deferred()
  const wy = deferred()
  const h = harness({
    detail: () => qq.promise,
    wy: () => wy.promise,
  })
  await h.preloadDailyRecommendation('tx')
  const oldQq = h.getDailyRecommendation('tx')
  await Promise.resolve()
  assert.deepEqual(h.counts.details, ['111111'])
  const oldWy = h.getDailyRecommendation('wy')
  const stable = h.getRecommendationAccountKey('tx')
  const originalSession = h.getRecommendationSessionKey('tx')
  h.setCookie('tx', 'uin=222; qqmusic_key=fake')
  h.setCookie('tx', 'uin=123; qqmusic_key=fake')
  h.setCookie('wy', 'uid=999; MUSIC_U=fake')
  h.setCookie('wy', 'uid=456; MUSIC_U=fake')
  assert.equal(h.getRecommendationAccountKey('tx'), stable)
  assert.notEqual(h.getRecommendationSessionKey('tx'), originalSession)
  qq.resolve(standardDailyList)
  wy.resolve({ list: [song] })
  assert.equal((await oldQq).songs.length, 0)
  assert.equal((await oldWy).songs.length, 0)
  assert.equal((await h.getDailyRecommendation('tx')).songs[0], song)
  assert.equal((await h.getDailyRecommendation('wy')).songs[0], song)
  assert.equal(h.counts.discover, 2)
  assert.equal(h.counts.wy, 2)
})

test('QQ and WY guests skip personalized daily endpoints; KG guest can get device recommendations', async () => {
  const h = harness()
  h.setCookie('tx', '')
  h.setCookie('wy', '')
  assert.equal((await h.getDailyRecommendation('tx')).songs.length, 0)
  assert.equal((await h.getDailyRecommendation('wy')).songs.length, 0)
  assert.equal((await h.getDailyRecommendation('kg')).songs[0], song)
  assert.equal(h.counts.discover, 0)
  assert.equal(h.counts.wy, 0)
  assert.equal(h.counts.kg, 1)
})

test('manual refresh refreshes only the requested platform and dedupes concurrent callers', async () => {
  const h = harness()
  await h.getDailyRecommendation('wy')
  await h.getDailyRecommendation('kg')
  const refresh = h.preloadDailyRecommendation('wy', { force: true })
  assert.equal(h.getDailyRecommendation('wy', { force: true }), refresh)
  await refresh
  await h.getDailyRecommendation('kg')
  assert.equal(h.counts.wy, 2)
  assert.equal(h.counts.kg, 1)
})

test('KG guest daily requests reuse generated device identity without marking login expired', async () => {
  const setting = { 'common.kg_cookie': '' }
  const state = { setting }
  const md5 = { stringMd5: (value) => createHash('md5').update(value).digest('hex') }
  const shared = load('src/utils/musicSdk/kg/utils/shared.js', {
    '@/store/setting/state': state,
    'react-native-quick-md5': md5,
  })
  const requests = []
  const expired = []
  const sdk = load('src/utils/musicSdk/kg/dailyRec.js', {
    '../../request': { httpFetch: (url, options) => {
      requests.push({ url, options })
      return {
        promise: Promise.resolve({ statusCode: 200, body: { status: 0, error_code: 1000 } }),
      }
    } },
    'react-native-quick-md5': md5,
    '../../index': {},
    './quality_detail': {},
    './utils/shared': shared,
    '@/store/setting/state': state,
    '@/utils/hooks/useCookieGuard': { markCookieExpired: (...args) => expired.push(args) },
  }).default
  await assert.rejects(sdk.getRecommendSongs())
  assert.equal(requests.length, 3)
  assert.equal(expired.length, 0)
  const { dfid, mid } = requests[0].options.params
  assert.match(dfid, /^[A-Z0-9]{24}$/)
  assert.match(mid, /^[a-f0-9]{32}$/)
  for (const { options } of requests) {
    assert.equal(options.params.userid, 0)
    assert.equal(options.params.dfid, dfid)
    assert.equal(options.params.mid, mid)
    assert.equal(options.headers.Cookie, `mid=${mid}`)
  }
  const home = load('src/utils/musicSdk/kg/homeFeed.js', {
    '../../request': { httpFetch: (url, options) => {
      requests.push({ url, options })
      return {
        promise: Promise.resolve({ statusCode: 200, body: { status: 1, data: [{ hash: 'fake-song' }] } }),
      }
    } },
    './topCard': { transformSongList: (songs) => songs },
    'react-native-quick-md5': md5,
    './utils/shared': shared,
    '@/utils/log': { log: { error() {} } },
    '@/store/setting/state': state,
  }).default
  const guestSongs = await home.getGuessSongs()
  assert.equal(guestSongs.length, 1)
  assert.equal(new URL(requests.at(-1).url).searchParams.get('mid'), mid)
  assert.equal(requests.at(-1).options.headers.Cookie, `mid=${mid}`)
  assert.equal(requests.at(-1).options.body.mid, mid)
  setting['common.kg_cookie'] = 'userid=456; token=fake; mid=my-mid; dfid=my-device'
  await assert.rejects(sdk.getRecommendSongs(2))
  assert.equal(requests.at(-1).options.headers.Cookie, setting['common.kg_cookie'])
  assert.equal(requests.at(-1).options.params.userid, 456)
  assert.equal(expired.length, 1)
  await home.getGuessSongs()
  assert.equal(requests.at(-1).options.headers.Cookie, 'mid=my-mid')
  assert.equal(requests.at(-1).options.body.mid, 'my-mid')
})

test('shared QQ snapshots notify both mounted consumers after refresh returns no candidates', async () => {
  let ids = ['111111']
  const h = harness({ discover: async () => ids })
  const home = []
  const mine = []
  const stopHome = h.subscribeQQDailyCandidates(() => home.push(h.getQQDailyCandidatesSnapshot()))
  const stopMine = h.subscribeQQDailyCandidates(() => mine.push(h.getQQDailyCandidatesSnapshot()))
  assert.equal(h.getQQDailyCandidatesSnapshot(), undefined)
  await h.preloadDailyRecommendation('tx')
  const present = h.getQQDailyCandidatesSnapshot()
  assert.equal(home[0], present)
  assert.equal(mine[0], present)
  ids = []
  const pending = h.preloadDailyRecommendation('tx', { force: true })
  assert.equal(h.getQQDailyCandidatesSnapshot(), present)
  await pending
  assert.equal(home[1], mine[1])
  assert.deepEqual(home[1].playlistIds, [])
  stopHome()
  stopMine()
})

test('QQ snapshots clear on account changes and never publish prior-account or prior-day discovery', async () => {
  const previous = deferred()
  let discovery = 0
  const h = harness({
    discover: () => {
      discovery++
      return discovery === 1 ? Promise.resolve(['111111']) : previous.promise
    },
  })
  const seen = []
  h.subscribeQQDailyCandidates(() => seen.push(h.getQQDailyCandidatesSnapshot()))
  await h.preloadDailyRecommendation('tx')
  const pending = h.preloadDailyRecommendation('tx', { force: true })
  h.setCookie('tx', 'uin=456; qqmusic_key=fake')
  assert.equal(h.getQQDailyCandidatesSnapshot(), undefined)
  previous.resolve(['222222'])
  await pending
  assert.equal(seen.length, 2)
  assert.deepEqual(seen[0].playlistIds, ['111111'])
  assert.equal(seen[1], undefined)
  await h.preloadDailyRecommendation('tx')
  h.nextDay()
  assert.equal(h.getQQDailyCandidatesSnapshot(), undefined)
})

test('explicit QQ refresh can clear candidates while old detail is pending', async () => {
  const oldDetail = deferred()
  let ids = ['111111']
  const h = harness({ discover: async () => ids, detail: () => oldDetail.promise })
  await h.preloadDailyRecommendation('tx')
  const old = h.getDailyRecommendation('tx')
  await Promise.resolve()
  assert.deepEqual(h.counts.details, ['111111'])
  ids = []
  await h.preloadDailyRecommendation('tx', { force: true })
  oldDetail.resolve(standardDailyList)
  assert.equal((await old).songs.length, 0)
  assert.equal((await h.getDailyRecommendation('tx')).songs.length, 0)
  assert.deepEqual(h.getQQDailyCandidatesSnapshot().playlistIds, [])
})

test('QQ cached daily detail keeps the real ID, metadata and full track list for the online overlay', async () => {
  const list = Array.from({ length: 35 }, (_, index) => ({ id: String(index) }))
  const h = harness({ detail: async () => ({ info: { name: '每日 30 首', author: 'QQ' }, list }) })
  const result = await h.getDailyRecommendation('tx')
  assert.equal(result.songs.length, 30)
  assert.equal(result.detail.id, result.id)
  assert.equal(result.detail.info.author, 'QQ')
  assert.equal(result.detail.list.length, 35)
  assert.equal(result.detail.maxPage, 2)
})

test('XiaoAi QQ daily uses the legacy fallback path and shares candidate discovery', async () => {
  const calls = []
  const pushed = []
  const legacyResult = deferred()
  let account = 'account-a'
  const xiaoai = load('src/core/xiaoaiService.ts', {
    '@/utils/log': { log: { error() {} } },
    '@/utils/tools': {},
    '@/utils/voiceCommandHandler': { parseVoiceCommand: () => ({ type: 'daily_recommend', platform: 'tx' }) },
    '@/utils': {},
    '@/config/platform': { PLATFORM_LABELS: { tx: 'QQ' } },
    '@/core/xiaomusic/xiaomiCloud': {},
    '@/core/xiaomusic/push': {},
    '@/core/xiaomusic/xiaomiPlaylistService': {
      pushPlaylist: (songs) => { pushed.push(songs) }, getDisplaySong() {}, getCurrent() {},
    },
    '@/core/xiaomusic/xiaoaiCast': { isCastActive: () => false },
    '@/utils/musicSdk': { tx: { dailyRec: { async getDailyRecommend(retry, candidates) {
      calls.push([retry, await candidates()])
      return legacyResult.promise
    } } } },
    '@/store/setting/state': { setting: {} },
    '@/store/setting/action': {},
    '@/store/list/state': {},
    '@/store/user/state': {},
    '@/core/list': {},
    '@/core/dailyRecommendation': {
      getRecommendationDayKey: () => '2026-12-16',
      getRecommendationSessionKey: () => account,
      preloadDailyRecommendation: async () => ({ playlistIds: [] }),
      getDailyRecommendation: () => { throw new Error('QQ voice should keep the old fallbacks') },
    },
    'react-native-background-timer': {},
    '@/utils/nativeModules/utils': {},
  })
  const first = xiaoai.executeTextCommand('QQ daily')
  legacyResult.resolve({ list: [song] })
  await first
  assert.deepEqual(calls, [[0, []]])
  assert.deepEqual(pushed, [[song]])
  const switched = xiaoai.executeTextCommand('QQ daily')
  account = 'account-b'
  await switched
  assert.deepEqual(pushed, [[song]])
})

test('home and mine share one midnight timer and one foreground listener', () => {
  let clock = new Date(2026, 11, 16, 23, 59, 59).getTime()
  const timers = new Map()
  const appListeners = new Set()
  let notified = 0
  const { useRecommendationDay } = load('src/screens/Home/Vertical/recommendationDay.ts', {
    react: { useSyncExternalStore: (subscribe) => subscribe(() => { notified++ }) },
    'react-native': { AppState: { addEventListener(_event, listener) {
      appListeners.add(listener)
      return { remove: () => appListeners.delete(listener) }
    } } },
    '@/core/dailyRecommendation': { getRecommendationDayKey: (date = new Date(clock)) => date.toDateString() },
  }, {
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [clock])) }
    },
    setTimeout(fn, wait) { timers.set(fn, wait); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  })
  const stopHome = useRecommendationDay()
  const stopMine = useRecommendationDay()
  assert.equal(appListeners.size, 1)
  assert.deepEqual([...timers.values()], [1000])
  const first = [...timers.keys()][0]
  clock += 1000
  first()
  assert.equal(notified, 2)
  for (const listener of appListeners) listener('active')
  assert.equal(notified, 2)
  assert.equal(timers.size, 1)
  stopHome()
  assert.equal(timers.size, 1)
  stopMine()
  assert.equal(appListeners.size, 0)
  assert.equal(timers.size, 0)
})

test('legacy QQ voice daily reaches the official HTML and Guess alternatives after empty shared candidates', async () => {
  const events = []
  let useHtml = true
  let version = 1
  const sdk = load('src/utils/musicSdk/tx/dailyRec.js', {
    '../../request': { httpFetch(url) {
      events.push(new URL(url).pathname)
      return { promise: Promise.resolve({ body: useHtml ? '<a data-rid="123456">今日私享</a>' : '' }) }
    } },
    '@/store/setting/state': { setting: { 'common.tx_cookie': 'uin=123; skey=fake' } },
    '../../index': {}, '@/utils/musicSdk/utils': {}, './qqCookie': parse,
    './qqSessionAccess': {
      captureQQSession: () => ({ accountVersion: version }),
      isCurrentQQAccount: snapshot => snapshot.accountVersion === version,
    },
    './songList': { getListDetail: async id => { events.push(id); return standardDailyList } },
    './utils/crypto': {},
    './login': { parseQQCookieCredential: parse.parseQQCookieCredential },
    '@/utils/log': { txLog: { warn() {} } },
  }).default
  sdk.composeDailyRecommend = async () => { events.push('guess'); return { list: [song] } }
  const shared = async () => []
  assert.equal((await sdk.getDailyRecommend(0, shared)).list[0], song)
  assert.deepEqual(events.splice(0), ['/node/musicmac/v6/index.html', '123456'])
  useHtml = false
  assert.equal((await sdk.getDailyRecommend(0, shared)).list[0], song)
  assert.deepEqual(events.splice(0), ['/node/musicmac/v6/index.html', 'guess'])
  const discovery = deferred()
  const switched = sdk.getDailyRecommend(0, () => discovery.promise)
  version++
  discovery.resolve([])
  await assert.rejects(switched)
  assert.deepEqual(events, [])
})

test('a prior KG fallback failure cannot expire or retry using the new account', async () => {
  const response = deferred()
  const requests = []
  const expired = []
  const setting = { 'common.kg_cookie': 'userid=1; token=fake-one' }
  const sdk = load('src/utils/musicSdk/kg/dailyRec.js', {
    '../../request': { httpFetch: (_url, options) => {
      requests.push(options.headers.Cookie)
      return { promise: response.promise }
    } },
    'react-native-quick-md5': { stringMd5: value => value },
    '../../index': {},
    './quality_detail': {},
    './utils/shared': {
      getDeviceInfo: () => ({ mid: '-', dfid: '-' }),
      buildHeaders: () => ({}),
      signAndroidParams: () => 'mock',
    },
    '@/store/setting/state': { setting },
    '@/utils/hooks/useCookieGuard': { markCookieExpired: (...args) => expired.push(args) },
  }).default
  const pending = sdk.getEverydayRecommend()
  setting['common.kg_cookie'] = 'userid=2; token=fake-two'
  response.resolve({ body: { status: 0, error_code: 1000 } })
  await assert.rejects(pending)
  assert.deepEqual(requests, ['userid=1; token=fake-one'])
  assert.deepEqual(expired, [])
})

test('KG new-song signatures match the final HTTP query for guests and signed-in users', async () => {
  const state = { setting: { 'common.kg_cookie': '' } }
  const md5 = { stringMd5: value => createHash('md5').update(value).digest('hex') }
  const shared = load('src/utils/musicSdk/kg/utils/shared.js', {
    '@/store/setting/state': state,
    'react-native-quick-md5': md5,
  })
  const wire = []
  const request = load('src/utils/request.js', {
    'react-native-background-timer': { setTimeout: () => 1, clearTimeout() {} },
    './message': {},
    './musicSdk/options': {},
    pako: {},
    '@/store/setting/state': state,
    '@/utils/cookie': {},
    './musicSdk/tx/qqCookie': parse,
    '@/utils/log': { log: { error() {} } },
  }, {
    URLSearchParams,
    global: {
      AbortController,
      async fetch(url, options) {
        wire.push({ url: new URL(url), options })
        return { headers: {}, status: 200, text: async () => '{"status":1,"data":[]}' }
      },
    },
  })
  const sdk = load('src/utils/musicSdk/kg/dailyRec.js', {
    '../../request': request,
    'react-native-quick-md5': md5,
    '../../index': {},
    './quality_detail': {},
    './utils/shared': shared,
    '@/store/setting/state': state,
    '@/utils/hooks/useCookieGuard': {},
  }).default
  for (const token of ['', 'mock-token']) {
    state.setting['common.kg_cookie'] = token ? 'userid=456; token=mock-token; mid=m; dfid=d' : ''
    await sdk.getNewSongs()
    const { url, options } = wire.at(-1)
    assert.deepEqual(url.searchParams.getAll('token'), token ? [token] : [])
    const { signature, ...params } = Object.fromEntries(url.searchParams)
    assert.equal(signature, shared.signAndroidParams(params, options.body))
    assert.equal(url.pathname, '/musicadservice/container/v1/newsong_publish')
    assert.equal(JSON.parse(options.body).userid, token ? 456 : 0)
    assert.equal(options.headers.Cookie, state.setting['common.kg_cookie'] || 'mid=undefined')
  }
})
