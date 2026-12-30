import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = path.resolve(process.cwd(), 'src')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n')

test('scan.ts 必须调用 planScan / canScanOwnDownloadDir（不能再手写扫描根判定）', () => {
  const src = read('screens/Home/Views/LocalMusic/scan.ts')
  assert.match(src, /planScan\(/)
  assert.match(src, /canScanOwnDownloadDir\(/)
  assert.doesNotMatch(src, /!!onlyScanFolders \|\|/)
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
  assert.match(src, /saveTasks[\s\S]{0,200}storageDataPrefix\.userApi, data\.list/)
})

test('删除插件：data 层未命中要重读存储，UI 层不再用 finally 切音源', () => {
  const dataSrc = read('utils/data.ts')
  assert.match(dataSrc, /removedKeys = removeMatched\(\)/)
  assert.match(dataSrc, /await getUserApiList\(\)\r?\n\s+removedKeys = removeMatched\(\)/)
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

test('AM 旧播放地址缓存不能绕过本地解密缓存检查', () => {
  const src = read('core/music/online.ts')
  assert.match(src, /if \(!isRefresh && enableCacheValidation && currentMusicInfo\.source !== 'am'\)/)
})
