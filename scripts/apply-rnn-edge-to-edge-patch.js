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

const source = fs.readFileSync(TARGET, 'utf8')
const methods = ['hideNavigationBar', 'showNavigationBar', 'hideStatusBar', 'showStatusBar']
const anchor = 'object SystemUiUtils {'
const fitCall = 'applyImmersiveWindowFit(it)'
const fitMethod = `
    private fun applyImmersiveWindowFit(window: Window) {
        val immersive = window.context
            .getSharedPreferences("lx_system_bars", android.content.Context.MODE_PRIVATE)
            .getBoolean("immersive_fullscreen", true)
        WindowCompat.setDecorFitsSystemWindows(window, !immersive)
    }
`
const methodStart = (name) => `fun ${name}(window: Window?, view: View) {\n        window?.let {\n            `
if (source.includes(fitMethod) && methods.every((name) => source.includes(methodStart(name) + fitCall))) {
  console.log('[rnn-edge-to-edge-patch] immersive-aware policy already applied, skipped.')
  process.exit(0)
}

let updated = source
for (const name of methods) {
  const start = methodStart(name)
  // The pinned dependency can be pristine or already carry our old showNavigationBar patch.
  const from = [true, false]
    .map((value) => `${start}WindowCompat.setDecorFitsSystemWindows(window, ${value})`)
    .find((snippet) => updated.includes(snippet))
  if (!from || !updated.includes(anchor)) {
    console.warn(`[rnn-edge-to-edge-patch] expected snippet not found for ${name}, skipped.`)
    process.exit(0)
  }
  updated = updated.replace(from, start + fitCall)
}

updated = updated.replace(anchor, anchor + '\n' + fitMethod)
fs.writeFileSync(TARGET, updated, 'utf8')
console.log('[rnn-edge-to-edge-patch] applied shared immersive policy to all system-bar visibility methods.')
