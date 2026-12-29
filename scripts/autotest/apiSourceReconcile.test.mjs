import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { planApiSourceReconcile } = require(
  '../../.tmp/autotest/src/core/apiSourceReconcile.js'
)

const SOURCES = ['wy', 'tx', 'kg', 'kw', 'mg', 'bilibili']
const list = [{ id: 'user_api_a' }, { id: 'user_api_b' }]

test('当前音源指向已删除的插件 → 回落到列表第一个（删插件后音源不能悬空）', () => {
  const plan = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: { currentApiSource: 'user_api_gone', apiSourceBySource: {} },
  })
  assert.equal(plan.nextApiSource, 'user_api_a')
})

test('当前音源仍存在 → 不改动', () => {
  const plan = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: { currentApiSource: 'user_api_b', apiSourceBySource: {} },
  })
  assert.equal(plan.nextApiSource, undefined)
  assert.equal(plan.nextApiSourceBySource, undefined)
})

test('当前音源为空 / 内置音源 id → 不归这里管', () => {
  const empty = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: { currentApiSource: '', apiSourceBySource: {} },
  })
  assert.equal(empty.nextApiSource, undefined)

  const builtin = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: { currentApiSource: 'kg', apiSourceBySource: {} },
  })
  assert.equal(builtin.nextApiSource, undefined)
})

test('插件列表为空 → 音源清空为 ""', () => {
  const plan = planApiSourceReconcile({
    list: [],
    sources: SOURCES,
    state: { currentApiSource: 'user_api_gone', apiSourceBySource: {} },
  })
  assert.equal(plan.nextApiSource, '')
})

test('按平台固定的插件指向不存在的 id → 只清掉失效项，其余保留', () => {
  const plan = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: {
      currentApiSource: 'user_api_a',
      apiSourceBySource: { wy: 'user_api_gone', tx: 'user_api_b' },
    },
  })
  assert.deepEqual(plan.nextApiSourceBySource, { tx: 'user_api_b' })
})

test('按平台固定项全部有效 → 不改动', () => {
  const plan = planApiSourceReconcile({
    list,
    sources: SOURCES,
    state: { currentApiSource: 'user_api_a', apiSourceBySource: { wy: 'user_api_b' } },
  })
  assert.equal(plan.nextApiSourceBySource, undefined)
})

test('Apple API 网关固定项保留', () => {
  const plan = planApiSourceReconcile({
    list: [],
    sources: ['am'],
    state: { currentApiSource: '', apiSourceBySource: { am: 'linglan_api' } },
  })
  assert.equal(plan.nextApiSourceBySource, undefined)
})

test('JOOX 内置选项在插件清理时保留', () => {
  const plan = planApiSourceReconcile({
    list: [],
    sources: ['joox'],
    state: { currentApiSource: '', apiSourceBySource: { joox: 'builtin' } },
  })
  assert.equal(plan.nextApiSourceBySource, undefined)
})
