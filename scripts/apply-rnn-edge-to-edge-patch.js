// 保持 react-native-navigation 页面切换时的 edge-to-edge 布局。
// RNN 默认 showNavigationBar() 会重新设置 decorFitsSystemWindows(true)，导致底部出现整块系统安全区背景。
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
  console.log('[rnn-edge-to-edge-patch] react-native-navigation 未安装，跳过。')
  process.exit(0)
}

const source = fs.readFileSync(TARGET, 'utf8')
const from = `fun showNavigationBar(window: Window?, view: View) {\n        window?.let {\n            WindowCompat.setDecorFitsSystemWindows(window, true)`
const to = `fun showNavigationBar(window: Window?, view: View) {\n        window?.let {\n            WindowCompat.setDecorFitsSystemWindows(window, false)`

if (source.includes(to)) {
  console.log('[rnn-edge-to-edge-patch] 已应用，跳过。')
  process.exit(0)
}
if (!source.includes(from)) {
  console.warn('[rnn-edge-to-edge-patch] 未找到预期片段，跳过。')
  process.exit(0)
}

fs.writeFileSync(TARGET, source.replace(from, to), 'utf8')
console.log('[rnn-edge-to-edge-patch] 已保持 showNavigationBar 的 edge-to-edge。')
