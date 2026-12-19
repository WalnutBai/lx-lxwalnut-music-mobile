import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const code = ts.transpileModule(
  readFileSync(new URL('../../src/screens/Home/Vertical/homeFeed.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }
).outputText
const yieldTurn = () => new Promise((resolve) => setImmediate(resolve))
const deferred = () => {
  let resolve
  const promise = new Promise((yes) => { resolve = yes })
  return { promise, resolve }
}
const song = (id) => ({ id, meta: { songId: id } })
const daily = (platform) => platform === 'tx'
  ? { playlistIds: ['987654'], songs: [] }
  : { playlistIds: [], songs: [song(platform)] }

function createHarness(loadDaily = async (platform) => daily(platform), kgFallback = async () => []) {
  const calls = []
  const kgFallbacks = []
  const builds = []
  const listeners = []
  const disk = new Map()
  const settings = { 'common.tx_cookie': 'A', 'common.wy_cookie': 'B', 'common.kg_cookie': 'C' }
  const marks = { tx: 'tx-A', wy: 'wy-B', kg: 'kg-C' }
  let day = '2026-12-15'
  let candidates
  const fallbacks = async () => ({ list: [] })
  const sdk = Object.fromEntries(['tx', 'wy', 'kg'].map((source) => [source, {
    homeFeed: { getArtists: fallbacks, getMvs: fallbacks },
    songList: { getList: async () => { builds.push(source); return { list: [] } } },
    artist: { getSimilar: fallbacks },
    extended: { getRoamSongs: fallbacks },
  }]))
  const mocks = {
    '@/utils/musicSdk': { default: sdk },
    '@/utils': { normalizeOnlineMusicInfo: (items) => items },
    '@/store/setting/state': { default: { setting: settings } },
    '@/core/onlineVisibility': { isOnlinePlatformVisible: (source) => ['tx', 'wy', 'kg'].includes(source) },
    '@/plugins/storage': {
      getData: async (key) => disk.get(key),
      getDataMultiple: async (keys) => keys.map((key) => [key, disk.get(key)]),
      saveData: async (key, value) => { disk.set(key, value) },
    },
    '@/core/leaderboard': {},
    '@/utils/musicSdk/tx/dailyRec': { default: {
      getGuessRecommend: fallbacks, getRecommendNewsong: fallbacks,
      getRadarRecommend: fallbacks, getHomeRecommendSongs: fallbacks,
    } },
    '@/utils/musicSdk/kg/dailyRec': { default: {
      getNewSongs: fallbacks,
      getEverydayRecommend: async () => { kgFallbacks.push(true); return kgFallback() },
    } },
    '@/utils/musicSdk/wy/dailyRec': { default: { getSimilarSongs: fallbacks, getRecPlaylists: fallbacks } },
    '@/utils/musicSdk/wy/homeFeed': { default: { getNewAlbums: fallbacks, getNewSongs: fallbacks } },
    '@/core/dailyRecommendation': {
      getRecommendationAccountKey: (source) => marks[source],
      getRecommendationDayKey: () => day,
      getQQDailyCandidatesSnapshot: () =>
        candidates?.day === day && candidates.mark === marks.tx ? candidates.result : undefined,
      preloadDailyRecommendation: async (source, options) => {
        calls.push([source, !!options?.force])
        const startedDay = day
        const mark = marks[source]
        const result = await loadDaily(source)
        if (source === 'tx' && startedDay === day && mark === marks.tx)
          candidates = { day, mark, result }
        return result
      },
    },
    './boardCovers': { fetchBoardCovers: async () => new Map() },
    './roamRec': { loadRoamSelection: async () => null, randomRoamSelection: () => ({ mode: 'DEFAULT' }) },
  }
  const exports = {}
  runInNewContext(code, {
    console: { warn() {}, log() {} }, exports, require: (id) => {
      assert.ok(mocks[id], `unexpected import ${id}`)
      return mocks[id]
    },
    global: { state_event: { on: (_, listener) => listeners.push(listener) } },
  })
  return {
    ...exports, calls, builds, disk, kgFallbacks,
    setDay: (value) => { day = value },
    setAccount: (platform, account, cookie = account) => {
      marks[platform] = account
      settings[`common.${platform}_cookie`] = cookie
      for (const listener of listeners) listener([`common.${platform}_cookie`])
    },
  }
}

test('cold preload starts the selected platform first, then starts the remaining platforms serially', async () => {
  const tx = deferred(), wy = deferred(), kg = deferred()
  const flights = { tx, wy, kg }
  const h = createHarness((source) => flights[source].promise)
  h.startHomeFeedPreload('tx')
  assert.equal(h.calls.length, 0)
  await yieldTurn()
  assert.deepEqual(h.calls, [['tx', false]])
  const same = h.fetchFeed('tx')
  assert.equal(h.fetchFeed('tx'), same)
  tx.resolve(daily('tx'))
  await same
  await yieldTurn()
  assert.deepEqual(h.calls, [['tx', false], ['wy', false]])
  assert.equal(h.cachedFeed('tx').featureCards.length, 0)
  assert.equal(h.hasContent(h.cachedFeed('tx')), true)
  wy.resolve(daily('wy'))
  await yieldTurn()
  assert.ok(h.calls.some(([p]) => p === 'kg'))
  kg.resolve(daily('kg'))
  await yieldTurn()
})

test('on-demand and manual refresh reuse in-flight work; manual refresh stays on the current platform', async () => {
  const h = createHarness()
  const first = h.fetchFeed('tx')
  assert.equal(h.fetchFeed('tx'), first)
  await first
  await h.fetchFeed('tx')
  assert.deepEqual(h.calls, [['tx', false]])
  await h.fetchFeed('tx', true)
  assert.deepEqual(h.calls, [['tx', false], ['tx', true]])
})

test('next day replaces or removes just the daily card without refetching the rest of the home feed', async () => {
  let gone = false
  const h = createHarness(async () => gone ? { playlistIds: [], songs: [] } : daily('tx'))
  const first = await h.fetchFeed('tx')
  assert.equal(first.featureCards.length, 0)
  assert.equal(h.hasContent(first), true)
  const builds = h.builds.length
  gone = true
  h.setDay('2026-12-16')
  const fresh = await h.fetchFeed('tx')
  assert.equal(fresh.featureCards.length, 0)
  assert.equal(h.cachedFeed('tx').featureCards.length, 0)
  assert.equal(h.hasContent(fresh), false)
  assert.equal(h.builds.length, builds)
  assert.deepEqual(h.calls, [['tx', false], ['tx', false]])
})

test('same-account cookie rotation keeps the cache; switched accounts cannot publish old results', async () => {
  const old = deferred()
  let firstTx = true
  const h = createHarness(async (source) => {
    if (source === 'tx' && firstTx) {
      firstTx = false
      return old.promise
    }
    return { playlistIds: [], songs: [song('guest')] }
  })
  h.startHomeFeedPreload('tx')
  await yieldTurn()
  const before = h.fetchFeed('tx')
  h.setAccount('tx', 'tx-A', 'renewed-A')
  assert.equal(h.fetchFeed('tx'), before)
  h.setAccount('tx', 'tx-B')
  h.setAccount('tx', 'tx-A')
  const now = h.fetchFeed('tx')
  assert.notEqual(now, before)
  old.resolve(daily('tx'))
  const stale = await before
  assert.equal(stale.featureCards.length, 0)
  await now
  assert.notEqual(h.cachedFeed('tx')?.featureCards?.[0]?.qqDaily, true)
})

test('a disk snapshot cannot hydrate another account', async () => {
  const h = createHarness()
  await h.fetchFeed('tx')
  h.setAccount('tx', 'different')
  assert.equal((await h.loadForFirstFrame('tx'))?.loginMark, undefined)
})

test('new-day home load does not join yesterdays flight or let its late result replace the snapshot', async () => {
  const yesterday = deferred()
  const today = deferred()
  let loads = 0
  const h = createHarness(() => (++loads === 1 ? yesterday.promise : today.promise))
  const old = h.fetchFeed('tx')
  h.setDay('2026-12-16')
  const current = h.fetchFeed('tx')
  assert.notEqual(old, current)
  assert.equal(h.fetchFeed('tx'), current)
  today.resolve(daily('tx'))
  assert.equal((await current).dailyDay, '2026-12-16')
  yesterday.resolve(daily('tx'))
  await old
  assert.deepEqual(h.calls, [['tx', false], ['tx', false]])
  assert.equal(h.cachedFeed('tx').dailyDay, '2026-12-16')
})

test('KG home daily uses the upstream short-list fallback without changing the primary songs row', async () => {
  const primary = Array.from({ length: 4 }, (_, i) => song('primary-' + i))
  const h = createHarness(async () => ({ playlistIds: [], songs: primary }), async () => [song('fallback')])
  const feed = await h.fetchFeed('kg')
  assert.deepEqual(Array.from(feed.featureCards[0].songs, item => item.id), ['fallback'])
  assert.deepEqual(Array.from(feed.kugouRecommendSongs, item => item.id), primary.map(item => item.id))
  assert.equal(h.kgFallbacks.length, 1)
  const five = createHarness(async () => ({ playlistIds: [], songs: [...primary, song('fifth')] }))
  assert.equal((await five.fetchFeed('kg')).featureCards[0].songs.length, 5)
  assert.equal(five.kgFallbacks.length, 0)
})
