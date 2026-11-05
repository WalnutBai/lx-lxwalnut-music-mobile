const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(
  ROOT,
  'node_modules',
  'react-native-video',
  'android',
  'src',
  'main',
  'java',
  'com',
  'brentvatne',
  'exoplayer',
  'FullScreenPlayerView.kt'
)

if (!fs.existsSync(TARGET)) {
  console.log('[rnv-fullscreen-cutout-patch] react-native-video not installed, skipped.')
  process.exit(0)
}

const MARK = 'LX_CUTOUT_PATCH'
let source = fs.readFileSync(TARGET, 'utf8')

if (source.includes(MARK)) {
  console.log('[rnv-fullscreen-cutout-patch] already applied, skipped.')
  process.exit(0)
}

const from = `        window?.let {
            val inset = WindowInsetsControllerCompat(it, it.decorView)`

const to = `        window?.let {
            // ${MARK}: 全屏 Dialog 允许延伸到挖孔区，否则横屏时窗口被系统避开挖孔 → 一侧空白
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                val cutoutLp = it.attributes
                cutoutLp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                it.attributes = cutoutLp
            }
            val inset = WindowInsetsControllerCompat(it, it.decorView)`

if (!source.includes(from)) {
  console.warn(
    '[rnv-fullscreen-cutout-patch] 未找到预期片段，跳过（react-native-video 版本可能变了）。'
  )
  process.exit(0)
}

fs.writeFileSync(TARGET, source.replace(from, to), 'utf8')
console.log('[rnv-fullscreen-cutout-patch] native fullscreen dialog cutout adaptation added.')
