import assert from 'node:assert/strict'
import fs from 'node:fs'
import nodePath from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const read = name => fs.readFileSync(new URL('../../' + name, import.meta.url), 'utf8')

test('startup and setting changes use the immersive toggle without changing separate hide controls', () => {
  const source = read('src/core/init/common.ts')
  const code = ts.transpile(source.slice(source.indexOf('  let hideNavigationBar'), source.indexOf('  handlePicUpdate()', source.indexOf('  let hideNavigationBar'))))
  const calls = []
  const initial = { 'common.hideNavigationBar': true, 'common.immersiveFullscreen': false }
  const update = vm.runInNewContext(code + '\nhandleSystemBarsUpdate', {
    setting: initial,
    setImmersiveFullscreen: value => calls.push(['immersive', value]),
    setSystemBarsVisibility: (...values) => calls.push(['bars', ...values]),
  })
  update(['common.immersiveFullscreen'], { 'common.immersiveFullscreen': true })
  update(['common.hideStatusBar'], { 'common.hideStatusBar': true })
  update(['common.langId'], {})
  assert.deepEqual(calls, [['immersive', false], ['immersive', true], ['bars', true, true]])
})

test('the active Ak settings page renders and updates the switch', () => {
  const path = 'src/screens/Home/Views/Setting/settings/Basic/'
  assert.match(read(path + 'index.tsx'), /<ImmersiveFullscreen\s*\/>/)
  const exports = {}
  const changes = []
  const hooks = {
    react: { memo: fn => fn },
    'react/jsx-runtime': { jsx: (component, props) => ({ component, props }) },
    '@/core/common': { updateSetting: setting => changes.push(Object.assign({}, setting)) },
    '@/lang': { useI18n: () => key => key },
    '@/store/setting/hook': { useSettingValue: () => false },
    '../../prts/AkRow': { default: 'AkRow' },
    '../../prts/AkSwitch': { default: 'AkSwitch' },
  }
  vm.runInNewContext(ts.transpile(read(path + 'ImmersiveFullscreen.tsx'), {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
  }), { exports, require: path => hooks[path] })
  const row = exports.default()
  assert.equal(row.props.label, 'setting_other_immersive_fullscreen')
  assert.equal(row.props.right.props.value, false)
  row.props.right.props.onChange(true)
  assert.deepEqual(changes, [{ 'common.immersiveFullscreen': true }])
})

test('RNN routes all four visibility methods through persisted fit policy on both pristine and legacy installs', () => {
  const patch = read('scripts/apply-rnn-edge-to-edge-patch.js')
  const root = 'node_modules/react-native-navigation/lib/android/app/src/main/java/com/reactnativenavigation/'
  const installed = new URL('../../' + root + 'utils/SystemUiUtils.kt', import.meta.url)
  const presenter = new URL('../../' + root + 'viewcontrollers/viewcontroller/Presenter.java', import.meta.url)
  const methods = ['hideNavigationBar', 'showNavigationBar', 'hideStatusBar', 'showStatusBar']
  const start = (method) => `fun ${method}(window: Window?, view: View) {\n        window?.let {\n            `
  const installedCode = fs.existsSync(installed) ? fs.readFileSync(installed, 'utf8') : ''
  const simple = [
    'object SystemUiUtils {',
    ...methods.map(method => start(method) + `WindowCompat.setDecorFitsSystemWindows(window, ${method.startsWith('show')})\n        }\n    }`),
    '}',
  ].join('\n')
  // npm postinstall may already have patched the installed source.
  let initial = installedCode.replace(/\n    private fun applyImmersiveWindowFit\(window: Window\) \{[\s\S]*?\n    \}\n/, '')
  for (const method of methods) {
    initial = initial.replace(start(method) + 'applyImmersiveWindowFit(it)',
      start(method) + `WindowCompat.setDecorFitsSystemWindows(window, ${method.startsWith('show')})`)
  }
  if (!initial) initial = simple
  if (fs.existsSync(presenter)) {
    const code = fs.readFileSync(presenter, 'utf8')
    assert.match(code, /applyOptions\([\s\S]*?applyStatusBarOptions\([\s\S]*?applyNavigationBarOptions\(/)
    assert.match(code, /onViewBroughtToFront\([\s\S]*?applyStatusBarOptions\(/)
    for (const method of methods) assert.match(code, new RegExp('SystemUiUtils\\.' + method + '\\('))
  }
  for (const legacy of [false, true]) {
    let source = legacy
      ? initial.replace(start('showNavigationBar') + 'WindowCompat.setDecorFitsSystemWindows(window, true)',
        start('showNavigationBar') + 'WindowCompat.setDecorFitsSystemWindows(window, false)')
      : initial
    let writes = 0
    const exit = Symbol('exit')
    const context = {
      __dirname: '/mock/scripts',
      require: name => name === 'path' ? nodePath : {
        existsSync: () => true,
        readFileSync: () => source,
        writeFileSync: (_path, result) => { source = result; writes++ },
      },
      process: { exit: () => { throw exit } },
      console: { log() {}, warn() {} },
    }
    for (let index = 0; index < 2; index++) {
      try { vm.runInNewContext(patch, { ...context }) }
      catch (error) { assert.equal(error, exit) }
    }
    assert.equal(writes, 1)
    assert.match(source, /getBoolean\("immersive_fullscreen", true\)/)
    assert.match(source, /setDecorFitsSystemWindows\(window, !immersive\)/)
    for (const method of methods) assert.ok(source.includes(start(method) + 'applyImmersiveWindowFit(it)'))
    assert.equal(source.match(/WindowCompat\.setDecorFitsSystemWindows\(/g)?.length, 1)
  }
})

test('native startup and runtime share insets, and both bottom-inset paths stop compensating when off', () => {
  const dir = 'android/app/src/main/java/com/lxwalnut/music/mobile/'
  const entry = read(dir + 'MainActivity.java')
  const bridge = read(dir + 'utils/UtilsModule.java')
  assert.match(entry, /isImmersiveFullscreen\(this\)[\s\S]*?configureSystemBarInsets\(window, immersiveFullscreen\)/)
  assert.match(bridge, /applyToWindow\(Window window[\s\S]*?configureSystemBarInsets\(window, immersiveFullscreen\)/)
  assert.match(bridge, /enabled \? \(view, insets\) -> WindowInsetsCompat.CONSUMED : null/)
  assert.match(bridge, /resolveBottomInsetPx\(Activity activity\) \{\s*if \(!immersiveFullscreen\) return 0;/)
  assert.match(bridge, /notifyBottomInsetChanged\(Activity activity\)[\s\S]*?resolveBottomInsetPx\(activity\)/)
  assert.match(bridge, /getBottomInsetPx\(Promise promise\)[\s\S]*?resolveBottomInsetPx\(currentActivity\)/)
})
