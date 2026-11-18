import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { planScan, canScanOwnDownloadDir } = require(
  '../../.tmp/autotest/src/screens/Home/Views/LocalMusic/scanPlan.js'
)

const DOWNLOAD = '/storage/emulated/0/Music/LX-X Music'
const EXT = '/storage/emulated/0'
const D3 = '/storage/emulated/0/MyMusic'
const SD = '/storage/1234-5678'

const base = {
  onlyScanFolders: false,
  scanFolders: [],
  blockFolders: [],
  blockEnabled: false,
  ownDownloadDir: DOWNLOAD,
  externalRoots: [EXT],
}

test('白名单 + 列表为空 → 下载目录就是默认扫描根（原 bug 的核心场景）', () => {
  const plan = planScan({ ...base, onlyScanFolders: true })
  assert.deepEqual(plan.baseRoots, [DOWNLOAD])
  assert.equal(plan.whitelistEmpty, true)
  assert.equal(plan.ownExcluded, false)
  // 已在 baseRoots 里，不能再补扫一次
  assert.equal(plan.ownNeedForced, false)
  // 不能把自己扣掉
  assert.deepEqual(plan.treeBlockFolders, [])
  assert.equal(plan.treeSkipBlocked, true)
})

test('白名单 + 列表非空且不含下载目录 → 只扫白名单，下载目录被扣掉', () => {
  const plan = planScan({ ...base, onlyScanFolders: true, scanFolders: [D3] })
  assert.deepEqual(plan.baseRoots, [D3])
  assert.equal(plan.ownExcluded, true)
  assert.equal(plan.ownNeedForced, false)
  assert.deepEqual(plan.treeBlockFolders, [DOWNLOAD])
})

test('白名单 + 列表精确包含下载目录 → 能扫到它，且不被自己扣掉（互审补的边界）', () => {
  const plan = planScan({ ...base, onlyScanFolders: true, scanFolders: [DOWNLOAD] })
  assert.deepEqual(plan.baseRoots, [DOWNLOAD])
  assert.equal(plan.ownListedExplicitly, true)
  assert.equal(plan.ownExcluded, false)
  assert.deepEqual(plan.treeBlockFolders, [])
  assert.equal(plan.ownNeedForced, false)
})

test('全盘模式 + 排除列表命中下载目录 → 排除列表必须传进 scanTree（互审发现的回归点）', () => {
  const plan = planScan({ ...base, blockEnabled: true, blockFolders: [DOWNLOAD] })
  assert.deepEqual(plan.baseRoots, [EXT])
  assert.equal(plan.ownExcluded, true)
  // 关键：不是空数组
  assert.deepEqual(plan.treeBlockFolders, [DOWNLOAD])
  assert.equal(plan.treeSkipBlocked, true)
  assert.equal(plan.skipBlocked, true)
  assert.equal(plan.ownNeedForced, false)
})

test('全盘模式 + 未排除 + 外部根覆盖下载目录 → 不重复补扫', () => {
  const plan = planScan({ ...base })
  assert.deepEqual(plan.baseRoots, [EXT])
  assert.equal(plan.ownExcluded, false)
  assert.equal(plan.ownNeedForced, false)
  assert.deepEqual(plan.treeBlockFolders, [])
})

test('全盘模式 + 外部根枚举为空 → 只补扫下载目录', () => {
  const plan = planScan({ ...base, externalRoots: [] })
  assert.deepEqual(plan.baseRoots, [])
  assert.equal(plan.ownNeedForced, true)
})

test('全盘模式 + 外部根是 SD 卡（不含下载目录）→ 补扫下载目录', () => {
  const plan = planScan({ ...base, externalRoots: [SD] })
  assert.deepEqual(plan.baseRoots, [SD])
  assert.equal(plan.ownNeedForced, true)
})

test('白名单里父子目录并存 → 去重后只保留父目录', () => {
  const plan = planScan({ ...base, onlyScanFolders: true, scanFolders: ['/storage/emulated/0/a/b', '/storage/emulated/0/a'] })
  assert.deepEqual(plan.baseRoots, ['/storage/emulated/0/a'])
})

test('尾斜杠归一化：白名单写 /x/ 也算精确包含', () => {
  const plan = planScan({ ...base, onlyScanFolders: true, scanFolders: [`${DOWNLOAD}/`] })
  assert.equal(plan.ownListedExplicitly, true)
  assert.equal(plan.ownExcluded, false)
})

test('canScanOwnDownloadDir：白名单为空 / 显式包含 / 非空不含 / 全盘排除', () => {
  const baseInput = { scanFolders: [], blockFolders: [], blockEnabled: false, ownDownloadDir: DOWNLOAD }
  assert.equal(canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: true }), true)
  assert.equal(canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: true, scanFolders: [DOWNLOAD] }), true)
  assert.equal(canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: true, scanFolders: [D3] }), false)
  assert.equal(canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: false }), true)
  assert.equal(
    canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: false, blockEnabled: true, blockFolders: [DOWNLOAD] }),
    false
  )
  assert.equal(
    canScanOwnDownloadDir({ ...baseInput, onlyScanFolders: false, blockEnabled: true, blockFolders: [D3] }),
    true
  )
})
