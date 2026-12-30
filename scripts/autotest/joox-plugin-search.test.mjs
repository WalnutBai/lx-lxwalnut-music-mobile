import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const babel = require('@babel/core')
const source = fs.readFileSync('src/utils/musicSdk/joox/musicSearch.js', 'utf8')
const { code } = babel.transformSync(source, {
  configFile: false,
  babelrc: false,
  plugins: ['@babel/plugin-transform-modules-commonjs'],
})

const setup = (plugin, pluginId = 'user_api_test') => {
  let builtinCalls = 0
  let pluginCalls = 0
  const exports = {}
  const module = { exports }
  vm.runInNewContext(code, {
    exports,
    module,
    require(id) {
      if (id === '../../request') return { httpFetch: () => {
        builtinCalls++
        return { promise: Promise.resolve({ body: { section_list: [{ item_list: [{ song: [{ song_info: {
          id: 'builtin', name: 'Builtin', artist_list: [], play_duration: 1000,
        } }] }] }] } }) }
      } }
      if (id === '../../index') return { formatPlayTime: () => '00:01' }
      if (id === '@/utils/simplify-chinese-main') return { simplify: (s) => s }
      if (id === '@/utils/log') return { searchLog: { info() {}, warn() {}, error() {} } }
      if (id === '@/core/userApi') return {
        resolveUserApiAdapter: () => ({ id: pluginId, adapter: plugin == null ? undefined : {
          search(params) { pluginCalls++; return { promise: plugin(params) } },
        } }),
        waitUserApiSourceReady: async () => true,
      }
      throw Error(id)
    },
  })
  return { search: module.exports.default.search.bind(module.exports.default), calls: () => ({ builtinCalls, pluginCalls }) }
}

test('JOOX 插件搜索优先，结果保留歌曲 ID 与分页', async () => {
  const fixture = setup(async () => ({ list: [{ id: 'joox_123', name: 'Plugin', singer: 'Singer' }], allPage: 3, total: 42 }))
  const result = await fixture.search('Plugin', 2, 20)
  assert.equal(result.list[0].songmid, '123')
  assert.equal(result.list[0].source, 'joox')
  assert.equal(result.allPage, 3)
  assert.deepEqual(fixture.calls(), { builtinCalls: 0, pluginCalls: 1 })
})

for (const [name, plugin] of [
  ['空结果', async () => ({ list: [] })],
  ['失败', async () => { throw Error('failed') }],
  ['无效歌曲', async () => ({ list: [{ name: 'No ID' }] })],
]) {
  test(`JOOX 插件${name}回退内置搜索`, async () => {
    const fixture = setup(plugin)
    const result = await fixture.search('Builtin')
    assert.equal(result.list[0].songmid, 'builtin')
    assert.deepEqual(fixture.calls(), { builtinCalls: 1, pluginCalls: 1 })
  })
}

test('JOOX 内置选项不请求插件', async () => {
  const fixture = setup(async () => ({ list: [] }), 'builtin')
  await fixture.search('Builtin')
  assert.deepEqual(fixture.calls(), { builtinCalls: 1, pluginCalls: 0 })
})