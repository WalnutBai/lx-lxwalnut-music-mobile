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
      if (entry.name === '.gradle' || entry.name === 'build') {
        console.log('[rntp-eq-patch] skip build output', entry.name)
        continue
      }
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
