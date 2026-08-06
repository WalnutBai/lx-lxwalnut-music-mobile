// 固化对 react-native-track-player (lyswhut fork) 的均衡器改动。
// 原因：该依赖是 github git 引用，patch-package 无法正确生成/应用补丁
// （它会回退到 npm 官方版 2.1.2 当基线，与 fork 结构不一致导致失败）。
// 改为直接把修改后的 3 个源文件复制进 node_modules，简单且不会因上下文不匹配而失败。
// 在 package.json 的 postinstall 中调用，确保每次 npm install 后均衡器改动仍在。

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(ROOT, 'scripts', 'rntp-eq')
const DEST_DIR = path.join(ROOT, 'node_modules', 'react-native-track-player')

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      copyDir(s, d)
    } else {
      fs.mkdirSync(path.dirname(d), { recursive: true })
      fs.copyFileSync(s, d)
      console.log('[rntp-eq-patch] applied', path.relative(ROOT, d))
    }
  }
}

if (!fs.existsSync(DEST_DIR)) {
  console.log('[rntp-eq-patch] react-native-track-player not installed yet, skip.')
  process.exit(0)
}

copyDir(SRC_DIR, DEST_DIR)
console.log('[rntp-eq-patch] done.')
