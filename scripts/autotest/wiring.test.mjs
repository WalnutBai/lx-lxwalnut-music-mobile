import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = path.resolve(process.cwd(), 'src')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

/**
 * 「接线」检查：纯逻辑模块本身有单测，但如果真实调用点绕过它们（回到手写判定），
 * 那些单测就形同虚设。这里直接对源码做结构断言，防止后人回退。
 */

test('scan.ts 必须调用 planScan / canScanOwnDownloadDir（不能再手写扫描根判定）', () => {
  const src = read('screens/Home/Views/LocalMusic/scan.ts')
  assert.match(src, /planScan\(/)
  assert.match(src, /canScanOwnDownloadDir\(/)
  // 旧 bug 的写法：白名单一律排除下载目录
  assert.doesNotMatch(src, /!!onlyScanFolders \|\|/)
  // 旧回归：全盘模式下把排除列表置空
  assert.doesNotMatch(src, /treeBlockFolders = onlyScanFolders && !whitelistEmpty/)
})

test('LocalMusicPage 必须走 decideHomePageAction（不能在事件回调里裸调 setVisible(false)）', () => {
  const src = read('screens/Home/Vertical/Main.tsx')
  assert.match(src, /decideHomePageAction\(/)
  const pageBlock = src.slice(src.indexOf('const LocalMusicPage'), src.indexOf('const SettingPage'))
  assert.match(pageBlock, /runAction\('themeUpdated'\)/)
  assert.match(pageBlock, /runAction\('languageChanged'\)/)
})

test('首页抽屉点当前页必须补广播（自愈兜底）', () => {
  const src = read('screens/Home/Vertical/DrawerNav.tsx')
  assert.match(src, /navActiveIdUpdated\(targetId as InitState\['navActiveId'\]\)/)
})

test('overwriteUserApis 必须同步插件缓存，并校正音源设置', () => {
  const src = read('core/userApi.ts')
  assert.match(src, /replaceUserApiListCache\(data\.list\)/)
  assert.match(src, /reconcileApiSourceSettings\(data\.list\)/)
  assert.match(src, /planApiSourceReconcile\(/)
  // 列表要和脚本同批落盘（原子性）
  assert.match(src, /saveTasks[\s\S]{0,200}storageDataPrefix\.userApi, data\.list/)
})

test('删除插件：data 层未命中要重读存储，UI 层不再用 finally 切音源', () => {
  const dataSrc = read('utils/data.ts')
  assert.match(dataSrc, /removedKeys = removeMatched\(\)/)
  assert.match(dataSrc, /await getUserApiList\(\)\n\s+removedKeys = removeMatched\(\)/)
  assert.match(dataSrc, /replaceUserApiListCache/)
  assert.match(dataSrc, /stripLegacyScript/)

  const sourceSrc = read('screens/Home/Views/Setting/settings/Basic/Source.tsx')
  assert.match(sourceSrc, /removeUserApi\(\[id\]\)\.then\(/)
  assert.doesNotMatch(sourceSrc, /removeUserApi\(\[id\]\)\.finally\(/)
})

test('扫描结果为 0 首时不得覆盖已有曲库', () => {
  const src = read('screens/Home/Views/LocalMusic/store.ts')
  assert.match(src, /empty_result_ignored/)
  assert.match(src, /prevSongCount > 0/)
})

test('下载路径变更要触发一次新目录扫描', () => {
  const src = read('screens/Home/Views/LocalMusic/store.ts')
  assert.match(src, /configUpdated[\s\S]{0,200}download\.path/)
  assert.match(src, /download_path_changed/)
})
