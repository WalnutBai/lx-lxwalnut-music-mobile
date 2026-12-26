import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const load = (path, modules = {}, globals = {}, source = read(path)) => {
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  })
  assert.deepEqual(diagnostics, [])
  const module = { exports: {} }
  runInNewContext(outputText, {
    ...globals,
    module,
    exports: module.exports,
    require(name) {
      assert.ok(name in modules, `Unmocked module: ${name}`)
      return modules[name]
    },
  })
  return module.exports
}

const adapter = 'src/features/personal-daily/core/deps.ts'
const engine = 'src/features/personal-daily/core/personalDailyRec.ts'
const sdkRecord = { name: '月亮', singer: '樂隊', source: 'tx', songId: 42, songmid: 'aMid', strMediaMid: 'aFileMid' }

const ENABLED = 'personalDailyRec.enabled'
const SNAPSHOT = 'personalDailyRec.v2'
const PROFILE = 'personalDailyRec.profile.v2'
const HISTORY = 'personalDailyRec.history.v2'
const TODAY = '2026-12-18'
const DATA_KEYS = [SNAPSHOT, PROFILE, HISTORY]
const SOURCES = ['kg', 'wy', 'tx', 'kw']

const deferred = () => {
  let resolve
  const promise = new Promise((fn) => { resolve = fn })
  return { promise, resolve }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))
const waitFor = async (condition) => {
  for (let i = 0; i < 10 && !condition(); i++) await flush()
  assert.ok(condition(), 'expected async work to start')
}

const fixture = ({
  enabled = true,
  storedEnabled = true,
  initialData = {},
  stats = [],
  history = [],
  loved = [],
  responses = {},
  platforms = Object.keys(responses),
  beforeSave = async () => {},
} = {}) => {
  const data = new Map(Object.entries(initialData))
  if (storedEnabled != null) data.set(ENABLED, storedEnabled)
  const calls = []
  const writes = []
  let historyReads = 0
  let now = new Date(2026, 11, 18, 9).getTime()
  let timerId = 0
  const timers = new Map()
  const dates = class extends Date { static now() { return now } }
  const globals = {
    Date: dates,
    setTimeout(callback, delay) {
      const id = ++timerId
      timers.set(id, { callback, due: now + Math.max(0, delay) })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
  }
  const utilsFile = 'src/utils/index.ts'
  const utilsSource = read(utilsFile)
  const convert = load(utilsFile, {}, {}, utilsSource.slice(
    utilsSource.indexOf('export const toNewMusicInfo ='),
    utilsSource.indexOf('export const normalizeOnlineMusicInfo ='),
  ))
  const deps = load(adapter, {
    '@/plugins/storage': {
      getData: async (key) => data.get(key) ?? null,
      saveData: async (key, value) => {
        writes.push(key)
        await beforeSave(key, value)
        data.set(key, value)
      },
      removeData: async (key) => { data.delete(key) },
    },
    '@/utils/data': { getPlayHistory: async () => { historyReads++; return history } },
    '@/core/player/playStatsStore': { getPlayStatsRange: async (start, end) => stats.filter(item => item.playedAt >= start && item.playedAt < end), hasPlayStats: async () => !!stats.length },
    '@/utils/listManage': { getListMusics: async () => typeof loved === 'function' ? loved() : loved },
    '@/config/constant': { LIST_IDS: { LOVE: 'love' } },
    '@/utils': convert,
    '@/core/onlineVisibility': { isSearchPlatformEnabled: (source) => enabled && platforms.includes(source) },
    '@/utils/musicSdk': Object.fromEntries(Object.entries(responses).map(([source, response]) => [
      source, { musicSearch: { search: async (...args) => {
        calls.push([source, ...args])
        const list = typeof response === 'function' ? await response(...args) : response
        return { list }
      } } },
    ])),
  }, globals)
  return {
    ...deps,
    get historyReads() { return historyReads },
    ...load(engine, { './deps': deps }, globals),
    calls,
    data,
    writes,
    async advance(ms) {
      now += ms
      const finished = [...timers.entries()].filter(([, t]) => t.due <= now)
      finished.sort((a, b) => a[1].due - b[1].due)
      for (const [id, { callback }] of finished) {
        if (timers.delete(id)) callback()
      }
      await flush()
    },
    nextDay() { now = new Date(2026, 11, 19, 9).getTime() },
  }
}

const song = (id, name, singer, interval = 180) => ({
  id: `wy_${id}`,
  name,
  singer,
  interval,
  source: 'wy',
  meta: { songId: id },
})

const largeFavorites = () => Array.from({ length: 13 }, (_, index) => ({
  ...song(index + 1, `种子歌${index}`, `歌手${index}`),
  album: ['摇滚', '爵士', '民谣', '古典'][index % 4],
}))

const compactedStats = () => Array.from({ length: 13 }, (_, index) => ({
  musicInfo: null,
  musicId: `tx_mid${index}`,
  name: `历史歌曲${index}`,
  singer: `历史歌手${index}`,
  source: 'tx',
  playedAt: new Date(2026, 11, 16).getTime(),
  playTime: 190,
  maxTime: 190,
}))

test('private search conversion preserves QQ playback keys and WY/KW results without raw id', async () => {
  const f = fixture({ responses: {
    tx: [sdkRecord],
    wy: [{ name: '网易歌', singer: '歌手', source: 'wy', songmid: 76 }],
    kw: [{ name: '酷我歌', singer: '歌手', source: 'kw', songmid: '88' }],
  } })
  const [qq] = await f.deps.search('tx', '樂隊', 1, 8)
  assert.equal(qq.id, 'tx_aMid')
  assert.equal(qq.meta.songmid, 'aMid')
  assert.equal(qq.meta.strMediaMid, 'aFileMid')
  assert.equal(qq.meta.id, 42)
  assert.equal((await f.deps.search('wy', '歌手', 1, 8))[0].id, 'wy_76')
  assert.equal((await f.deps.search('kw', '歌手', 1, 8))[0].id, 'kw_88')
  assert.equal(f.calls[0][5].enableSerpApi, false)
})

test('disabled search platforms do not receive listeners’ search queries', async () => {
  const f = fixture({ enabled: false, responses: { tx: [sdkRecord] } })
  assert.equal((await f.deps.search('tx', '樂隊', 1, 8)).length, 0)
  assert.equal(f.calls.length, 0)
})

test('favorites seed the daily snapshot and a same-day open reuses it', async () => {
  const love = { id: 'wy_7', name: '晚安', singer: '歌手', source: 'wy', meta: { songId: 7 } }
  const f = fixture({ loved: [love] })
  const first = await f.getPersonalDailyRec()
  assert.equal(first.songs[0].id, love.id)
  assert.equal(await f.getPersonalDailyRec(), first)
  const second = await f.refreshPersonalDailyRec()
  assert.equal(second.batch, first.batch + 1)
  f.nextDay()
  const next = await f.getPersonalDailyRec()
  assert.notEqual(next.date, first.date)
  assert.equal(next.batch, 1)
})

test('compacted histories can seed search but are never emitted as incomplete tracks', async () => {
  const f = fixture({
    stats: [{ musicInfo: null, musicId: 'tx_aMid', name: '月亮', singer: '樂隊', source: 'tx', playedAt: new Date(2026, 11, 16).getTime(), playTime: 190 }],
    responses: { tx: [] },
  })
  const result = await f.getPersonalDailyRec()
  assert.ok(f.calls.some(([, query]) => query.includes('月亮') || query.includes('樂隊')))
  assert.equal(result.songs.length, 0)
})


test('English artist names remain intact in local-profile candidate queries', async () => {
  const love = { id: 'wy_7', name: '晚安', singer: 'Taylor Swift feat. Ed Sheeran', source: 'wy', meta: { songId: 7 } }
  const f = fixture({ loved: [love], responses: { tx: [] } })
  await f.getPersonalDailyRec()
  const queries = f.calls.map(([, query]) => query)
  assert.ok(queries.includes('Taylor Swift'))
  assert.ok(queries.includes('Ed Sheeran'))
})

test('new profiles default to off without loading a profile or dispatching queries', async () => {
  let profileLoads = 0
  const f = fixture({
    storedEnabled: null,
    loved() { profileLoads++; return largeFavorites() },
    responses: { tx: [sdkRecord] },
    initialData: { [SNAPSHOT]: { date: TODAY, songs: [sdkRecord], batch: 1 } },
  })
  assert.equal(await f.isPersonalDailyEnabled(), false)
  assert.equal((await f.getPersonalDailyRec()).songs.length, 0)
  assert.equal((await f.refreshPersonalDailyRec()).songs.length, 0)
  assert.equal((await f.deps.search('tx', '樂隊', 1, 8)).length, 0)
  assert.equal(f.cachedPersonalDailyRec(), null)
  assert.equal(profileLoads, 0)
  assert.equal(f.calls.length, 0)
  assert.equal(f.writes.length, 0)
})

test('each batch uses at most 20 distinct queries and never uses disabled platforms', async () => {
  const f = fixture({
    loved: largeFavorites(),
    responses: Object.fromEntries(SOURCES.map((source) => [source, []])),
    platforms: ['wy', 'tx', 'kw'],
  })
  await f.getPersonalDailyRec()
  assert.equal(f.calls.length, 20)
  const used = new Set(f.calls.map(([source]) => source))
  assert.deepEqual(used, new Set(['wy', 'tx', 'kw']))
  assert.equal(new Set(f.calls.map(([, query]) => query.toLowerCase().replace(/\s+/g, ''))).size, 20)
  assert.ok(f.calls.every(([, , page, limit]) => page === 1 && limit === 20))
})

test('8-second budget discards pending searches and old SDK calls keep their six slots', async () => {
  const pending = []
  let active = 0
  let peak = 0
  const stats = compactedStats()
  const f = fixture({
    stats,
    responses: {
      tx: async () => {
        const d = deferred()
        pending.push(d)
        active++
        peak = Math.max(active, peak)
        try { return await d.promise } finally { active-- }
      },
    },
  })
  const old = f.getPersonalDailyRec()
  await waitFor(() => pending.length === 6)
  await f.advance(7999)
  assert.equal(f.calls.length, 6)
  await f.advance(1)
  assert.equal((await old).songs.length, 0)
  assert.equal(f.data.has(SNAPSHOT), false)
  assert.equal(f.writes.length, 0)

  for (const entry of stats) {
    entry.name = '新批' + entry.name
    entry.singer = '新批' + entry.singer
  }
  const next = f.refreshPersonalDailyRec()
  await flush()
  assert.equal(f.calls.length, 6, 'expired in-flight SDK calls still occupy the limiter')
  const oldCalls = pending.slice()
  for (const d of oldCalls) d.resolve([sdkRecord])
  await waitFor(() => pending.length >= 12)
  assert.equal(f.calls.length, 12, 'only the next batch fills released SDK slots')
  assert.ok(f.calls.slice(6).every(([, query]) => query.startsWith('新批')))
  assert.equal(f.data.has(SNAPSHOT), false, 'late results do not update the snapshot')
  await f.advance(8000)
  assert.equal((await next).songs.length, 0)
  for (const d of pending) d.resolve([])
  await flush()
  assert.equal(f.calls.length, 12, 'no deadline-expired task starts after releasing slots')
  assert.equal(peak, 6)
})

test('normalized queries are only issued once per batch across keyword kinds', async () => {
  const f = fixture({
    loved: [song(1, 'Taylor SWIFT', 'Taylor Swift'), song(2, '同曲', '新艺人')],
    responses: { wy: [], tx: [] },
  })
  await f.getPersonalDailyRec()
  const keys = f.calls.map(([, name]) => name.toLowerCase().replace(/\s+/g, ''))
  assert.ok(keys.includes('taylorswift'))
  assert.equal(keys.length, new Set(keys).size)
})

test('same-day automatic and manual callers coalesce, then refresh failure keeps last valid result', async () => {
  const firstResponse = deferred()
  let respond = () => firstResponse.promise
  let profileLoads = 0
  const stats = compactedStats().slice(0, 1)
  const f = fixture({
    stats,
    loved() { profileLoads++; return [] },
    responses: { tx: () => respond() },
  })
  const first = f.getPersonalDailyRec()
  const foreground = f.getPersonalDailyRec()
  const manual = f.refreshPersonalDailyRec()
  await waitFor(() => f.calls.length === 2)
  firstResponse.resolve([sdkRecord])
  const got = await first
  assert.equal(got.songs.length, 1)
  assert.equal(await foreground, got)
  assert.equal(await manual, got)
  assert.equal(profileLoads, 1)
  assert.equal(f.data.get(SNAPSHOT).songs[0].id, got.songs[0].id)
  const writesAfterSuccess = f.writes.length

  respond = () => []
  // Use fresh query terms so the failure case does not reuse a prior search.
  stats[0].name = '另一个歌名'
  stats[0].singer = '另一个歌手'
  await f.refreshPersonalDailyRec()
  assert.equal(f.cachedPersonalDailyRec(), got)
  assert.equal(f.data.get(SNAPSHOT).songs[0].id, got.songs[0].id)
  assert.equal(f.writes.length, writesAfterSuccess)
})

test('legacy empty cache is ignored and another attempt can fetch same-day results', async () => {
  let result = []
  const f = fixture({
    stats: compactedStats().slice(0, 1),
    initialData: { [SNAPSHOT]: { date: TODAY, songs: [], batch: 9 } },
    responses: { tx: () => result },
  })
  assert.equal((await f.getPersonalDailyRec()).songs.length, 0)
  assert.ok(f.calls.length > 0)
  assert.equal(f.writes.length, 0)
  const priorCalls = f.calls.length
  result = [sdkRecord]
  const rec = await f.getPersonalDailyRec()
  assert.equal(rec.songs.length, 1)
  assert.ok(f.calls.length > priorCalls)
  assert.equal(f.data.get(SNAPSHOT).songs[0].id, rec.songs[0].id)
})

test('disabling cancels queued searches and discards late results from the old generation', async () => {
  const response = deferred()
  const f = fixture({
    stats: compactedStats(),
    responses: { tx: () => response.promise },
    initialData: { [SNAPSHOT]: { date: '2026-12-17', songs: [sdkRecord], batch: 1 }, [PROFILE]: {}, [HISTORY]: [] },
  })
  const notices = []
  const stop = f.subscribePersonalDailyEnabled((value) => notices.push(value))
  const pending = f.getPersonalDailyRec()
  await waitFor(() => f.calls.length === 6)
  const disabling = f.setPersonalDailyEnabled(false)
  await waitFor(() => notices.includes(false))
  response.resolve([sdkRecord])
  await disabling
  assert.equal((await pending).songs.length, 0)
  assert.equal(f.calls.length, 6)
  assert.ok(DATA_KEYS.every((key) => !f.data.has(key)))
  assert.ok(DATA_KEYS.every((key) => !f.writes.includes(key)))
  assert.equal(f.cachedPersonalDailyRec(), null)
  assert.equal((await f.getPersonalDailyRec()).songs.length, 0)
  stop()
})

test('disabling while a result write is underway cannot leave data behind', async () => {
  const write = deferred()
  const f = fixture({
    loved: [song(1, '奏鸣曲', '歌手')],
    beforeSave: async (key) => { if (key === SNAPSHOT) await write.promise },
  })
  const generating = f.getPersonalDailyRec()
  await waitFor(() => f.writes.includes(SNAPSHOT))
  const disabling = f.setPersonalDailyEnabled(false)
  write.resolve()
  await Promise.all([generating, disabling])
  assert.ok(DATA_KEYS.every((key) => !f.data.has(key)))
  assert.equal(f.data.get(ENABLED), false)
  assert.equal(f.cachedPersonalDailyRec(), null)
})

test('English songs participate in the same pool and clearly short tracks stay filtered', async () => {
  const f = fixture({
    loved: [song(1, 'English Title', 'English Artist', 200), song(2, '太短', '歌手', 119), song(3, '边界', '歌手', 120)],
  })
  const rec = await f.getPersonalDailyRec()
  const ids = Array.from(rec.songs, (item) => item.id)
  assert.ok(ids.includes('wy_1'))
  assert.ok(!ids.includes('wy_2'))
  assert.ok(ids.includes('wy_3'))
})

test('deadline retains successful replies obtained before the deadline', async () => {
  const pending = deferred()
  let replies = 0
  const f = fixture({
    stats: compactedStats(),
    responses: { tx: () => replies++ === 0 ? [sdkRecord] : pending.promise },
  })
  const first = f.getPersonalDailyRec()
  await waitFor(() => f.calls.length === 7)
  await f.advance(8000)
  const rec = await first
  assert.equal(rec.songs[0].id, 'tx_aMid')
  assert.equal(f.data.get(SNAPSHOT).songs[0].id, 'tx_aMid')
  pending.resolve([sdkRecord])
  await flush()
  assert.equal(f.calls.length, 7)
})

test('the existing opt-in API makes recommendations active and notifies subscribers', async () => {
  const notices = []
  const f = fixture({ storedEnabled: null, loved: [song(7, '晚安', '歌手')], responses: { tx: [] } })
  const stop = f.subscribePersonalDailyEnabled((value) => notices.push(value))
  await f.isPersonalDailyEnabled()
  await f.setPersonalDailyEnabled(true)
  assert.equal(await f.isPersonalDailyEnabled(), true)
  assert.equal(f.data.get(ENABLED), true)
  assert.equal(notices.at(-1), true)
  assert.equal((await f.getPersonalDailyRec()).songs[0].id, 'wy_7')
  assert.ok(f.calls.length > 0)
  stop()
})

test('rapid off/on cannot let a stale generation replace the new result', async () => {
  const oldReply = deferred()
  const stats = compactedStats().slice(0, 1)
  const newer = { ...sdkRecord, name: '新结果', songmid: 'freshMid' }
  let respond = () => oldReply.promise
  const f = fixture({ stats, responses: { tx: () => respond() } })
  const old = f.getPersonalDailyRec()
  await waitFor(() => f.calls.length === 2)
  const disabling = f.setPersonalDailyEnabled(false)
  const enabling = f.setPersonalDailyEnabled(true)
  await Promise.all([disabling, enabling])
  assert.equal(await f.isPersonalDailyEnabled(), true)
  stats[0].name = '新歌名'
  stats[0].singer = '新歌手'
  respond = () => [newer]
  const fresh = await f.getPersonalDailyRec()
  assert.equal(fresh.songs[0].id, 'tx_freshMid')
  oldReply.resolve([sdkRecord])
  await old
  await flush()
  assert.equal(f.cachedPersonalDailyRec().songs[0].id, 'tx_freshMid')
  assert.equal(f.data.get(SNAPSHOT).songs[0].id, 'tx_freshMid')
  assert.equal(f.data.get(ENABLED), true)
})

test('a successful empty lookup can use local favorites but all rejected lookups are not cached', async () => {
  const favorites = [song(1, '收藏歌', '歌手')]
  const successful = fixture({ loved: favorites, responses: { tx: [] } })
  const result = await successful.getPersonalDailyRec()
  assert.equal(result.songs[0].id, 'wy_1')
  assert.equal(successful.data.get(SNAPSHOT).songs[0].id, 'wy_1')

  const rejected = fixture({
    loved: favorites,
    responses: { tx: () => { throw new Error('offline') } },
  })
  assert.equal((await rejected.getPersonalDailyRec()).songs.length, 0)
  assert.ok(rejected.calls.length > 0)
  assert.ok(DATA_KEYS.every((key) => !rejected.data.has(key)))
})



test('statistics outside 30 days are not an empty history; only empty stats use legacy history', async () => {
  const history = [{...compactedStats()[0], musicInfo: song(9,'Legacy song','Legacy singer')}]
  const old = [{...compactedStats()[0], playedAt: new Date(2026,10,1).getTime()}]
  const withOld = fixture({stats:old,history,responses:{tx:[sdkRecord]}})
  await withOld.getPersonalDailyRec()
  assert.equal(withOld.historyReads,0)
  const empty = fixture({history,responses:{tx:[sdkRecord]}})
  await empty.getPersonalDailyRec()
  assert.equal(empty.historyReads,1)
})
