const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(
  ROOT,
  'node_modules',
  'react-native-navigation',
  'lib',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'reactnativenavigation',
  'utils',
  'SystemUiUtils.kt'
)

if (!fs.existsSync(TARGET)) {
  console.log('[rnn-edge-to-edge-patch] react-native-navigation not installed, skipped.')
  process.exit(0)
}

const FROM =
  'fun showNavigationBar(window: Window?, view: View) {\n        window?.let {\n            WindowCompat.setDecorFitsSystemWindows(window, true)'
// 兼容旧版「无条件 false」补丁的产出
const FROM_LEGACY =
  'fun showNavigationBar(window: Window?, view: View) {\n        window?.let {\n            WindowCompat.setDecorFitsSystemWindows(window, false)'
const TO =
  'fun showNavigationBar(window: Window?, view: View) {\n' +
  '        window?.let {\n' +
  '            // 「沉浸式全屏」开关：与 MainActivity / UtilsModule 共用同一份 SharedPreferences\n' +
  '            val immersive = it.context\n' +
  '                .getSharedPreferences("lx_system_bars", android.content.Context.MODE_PRIVATE)\n' +
  '                .getBoolean("immersive_fullscreen", true)\n' +
  '            WindowCompat.setDecorFitsSystemWindows(it, !immersive)'

const source = fs.readFileSync(TARGET, 'utf8')

if (source.includes(TO)) {
  console.log('[rnn-edge-to-edge-patch] immersive-aware patch already applied, skipped.')
  process.exit(0)
}
if (source.includes(FROM)) {
  fs.writeFileSync(TARGET, source.replace(FROM, TO), 'utf8')
  console.log('[rnn-edge-to-edge-patch] immersive-aware showNavigationBar applied.')
  process.exit(0)
}
if (source.includes(FROM_LEGACY)) {
  fs.writeFileSync(TARGET, source.replace(FROM_LEGACY, TO), 'utf8')
  console.log('[rnn-edge-to-edge-patch] legacy edge-to-edge replaced with immersive-aware.')
  process.exit(0)
}
console.warn('[rnn-edge-to-edge-patch] expected snippet not found, skipped.')
