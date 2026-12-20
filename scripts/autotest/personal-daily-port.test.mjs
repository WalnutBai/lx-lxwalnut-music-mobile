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

const fixture = ({ enabled = true, stats = [], loved = [], responses = {} } = {}) => {
  const data = new Map()
  const calls = []
  let now = new Date(2026, 11, 18, 9).getTime()
  const dates = class extends Date { static now() { return now } }
  const utilsFile = 'src/utils/index.ts'
  const utilsSource = read(utilsFile)
  const convert = load(utilsFile, {}, {}, utilsSource.slice(
    utilsSource.indexOf('export const toNewMusicInfo ='),
    utilsSource.indexOf('export const normalizeOnlineMusicInfo ='),
  ))
  const deps = load(adapter, {
    '@/plugins/storage': {
      getData: async (key) => data.get(key) ?? null,
      saveData: async (key, value) => { data.set(key, value) },
      removeData: async (key) => { data.delete(key) },
    },
    '@/utils/data': { getPlayHistory: async () => [], getPlayStats: async () => stats },
    '@/core/player/playStatsStore': { loadPlayStats: async () => stats, getPlayStatsList: () => stats },
    '@/utils/listManage': { getListMusics: async () => loved },
    '@/config/constant': { LIST_IDS: { LOVE: 'love' } },
    '@/utils': convert,
    '@/core/onlineVisibility': { isSearchPlatformEnabled: () => enabled },
    '@/utils/musicSdk': Object.fromEntries(Object.entries(responses).map(([source, list]) => [
      source, { musicSearch: { search: async (...args) => {
        calls.push([source, ...args])
        return { list }
      } } },
    ])),
  }, { Date: dates, setTimeout, clearTimeout })
  return {
    ...deps,
    ...load(engine, { './deps': deps }, { Date: dates }),
    calls,
    data,
    nextDay() { now = new Date(2026, 11, 19, 9).getTime() },
  }
}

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
