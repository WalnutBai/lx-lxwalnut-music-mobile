import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const source = read('src/utils/landscape.ts')
const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS })
const navCode = new Map(['src/navigation/navigation.ts', 'src/navigation/index.ts'].map(path => [
  path, ts.transpile(read(path), { module: ts.ModuleKind.CommonJS }),
]))
const base = {
  carMode: false,
  automotive: false,
  externalDisplay: false,
  onExternalDisplay: false,
  deskMode: false,
  largeScreen: false,
  systemLandscape: false,
}

function harness({ env = base, lock = false, car = false } = {}) {
  const settings = {
    'common.lockLandscape': lock,
    'common.autoLandscapeOnCar': true,
    'common.isCarMode': car,
  }
  const calls = []
  const exports = {}
  let next = Promise.resolve(env)
  let displayChange
  let configChange
  const imports = {
    '@/store/setting/state': { default: { setting: settings } },
    '@/core/common': { updateSetting: changes => Object.assign(settings, changes) },
    '@/utils/nativeModules/utils': {
      getDisplayEnvironment: () => next,
      onDisplayEnvironmentChange: fn => { displayChange = fn },
      setScreenOrientation: orientation => calls.push(orientation),
    },
    '@/utils/log': { log: { warn() {} } },
  }
  vm.runInNewContext(code, {
    exports,
    require: path => imports[path],
    global: { state_event: { on: (_event, fn) => { configChange = fn } } },
  })
  const options = []
  const home = { name: 'home', id: 'home-1' }
  const componentIds = [home]
  let nextFrame
  const navigation = {
    mergeOptions: (id, option) => options.push({ type: 'merge', id, option }),
    setDefaultOptions: option => options.push({ type: 'default', option }),
    setRoot: root => options.push({ type: 'root', root }),
    push: async (id, layout) => options.push({ type: 'push', id, layout }),
  }
  const navImports = {
    'react-native-navigation': { Navigation: navigation },
    './screenNames': { HOME_SCREEN: 'home', PLAY_DETAIL_SCREEN: 'playDetail', VISUALIZER_SCREEN: 'visualizer' },
    './utils': { getStatusBarStyle: () => 'light' },
    '@/store/theme/state': { default: { theme: {} } },
    '@/store/common/state': { default: { componentIds } },
    '@/store/setting/state': { default: { setting: settings } },
    '@/config/constant': { COMPONENT_IDS: { home: 'home', playDetail: 'playDetail', visualizer: 'visualizer' } },
    '@/utils/windowSizeTools': { windowSizeTools: { getSize: () => ({ width: 400 }) } },
    '@/utils/landscape': exports,
    '@/utils/nativeModules/utils': imports['@/utils/nativeModules/utils'],
  }
  const navContext = {
    __DEV__: false,
    requestAnimationFrame: callback => { nextFrame = callback },
    setTimeout: () => 0,
    clearTimeout() {},
    global: { state_event: { on() {} } },
    require: path => navImports[path] || {},
  }
  const loadNav = path => {
    const navExports = {}
    vm.runInNewContext(navCode.get(path), { ...navContext, exports: navExports })
    return navExports
  }
  const navigationActions = loadNav('src/navigation/navigation.ts')
  const navigationEntrypoint = loadNav('src/navigation/index.ts')
  return {
    ...exports,
    initCarModeWatch: () => exports.initCarModeWatch(navigationEntrypoint.applyOrientationToAll),
    navigationActions,
    options,
    enterVisualizer: () => componentIds.push({ name: 'visualizer', id: 'visualizer-1' }),
    runNextFrame: () => nextFrame?.(),
    settings,
    orientation: () => calls.at(-1),
    setEnv: value => { next = Promise.resolve(value) },
    change: reason => displayChange({ reason }),
    changeSetting: (key, value) => {
      settings[key] = value
      configChange([key])
    },
  }
}

test('an ordinary phone clears stale automatic car settings at startup', async () => {
  const h = harness({ car: true })
  await h.initCarModeWatch()
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
})

test('Activity resume detects projection on the display hosting the activity', async () => {
  const h = harness()
  await h.initCarModeWatch()
  h.setEnv({ ...base, onExternalDisplay: true })
  h.change('activity_resume')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(h.orientation(), 'landscape')
  assert.equal(h.settings['common.isCarMode'], true)
})

test('wired disconnect immediately clears car and ignores stale CAR until reconnect', async () => {
  const h = harness({ env: { ...base, carMode: true } })
  await h.initCarModeWatch()
  let finish
  h.setEnv(new Promise(resolve => { finish = resolve }))
  const previous = h.refreshDisplayEnvironment('configuration_changed')
  h.setEnv({ ...base, carMode: true })
  const detached = h.refreshDisplayEnvironment('usb_detached')
  assert.equal(h.orientation(), 'auto')
  await detached
  finish({ ...base, carMode: true })
  await previous
  assert.equal(h.settings['common.isCarMode'], false)
  await h.refreshDisplayEnvironment('enter_car_mode')
  assert.equal(h.orientation(), 'landscape')
})

test('wired reconnect re-arms a stale CAR signal without making ordinary USB a car', async () => {
  const h = harness({ env: { ...base, carMode: true } })
  await h.initCarModeWatch()
  await h.refreshDisplayEnvironment('usb_detached')
  await h.refreshDisplayEnvironment('configuration_changed')
  assert.equal(h.orientation(), 'auto')

  h.change('usb_attached')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(h.orientation(), 'landscape')
  assert.equal(h.settings['common.isCarMode'], true)

  h.setEnv(base)
  await h.refreshDisplayEnvironment('usb_detached')
  h.change('usb_attached')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
})

test('wireless removal suppresses lingering CAR signal after the projection is gone', async () => {
  const h = harness({ env: { ...base, carMode: true, externalDisplay: true } })
  await h.initCarModeWatch()
  h.setEnv({ ...base, carMode: true })
  await h.refreshDisplayEnvironment('display_removed')
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
})

test('a newer configuration snapshot still honors a pending wireless removal', async () => {
  const h = harness({ env: { ...base, carMode: true, externalDisplay: true } })
  await h.initCarModeWatch()
  let finishRemoval
  h.setEnv(new Promise(resolve => { finishRemoval = resolve }))
  const removing = h.refreshDisplayEnvironment('display_removed')
  h.setEnv({ ...base, carMode: true })
  await h.refreshDisplayEnvironment('configuration_changed')
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
  finishRemoval({ ...base, carMode: true })
  await removing
  assert.equal(h.orientation(), 'auto')
})

test('manual tablet and car modes are never rewritten by automatic disconnects', async () => {
  for (const car of [false, true]) {
    const h = harness({ lock: true, car })
    await h.initCarModeWatch()
    await h.refreshDisplayEnvironment('exit_car_mode')
    assert.equal(h.orientation(), 'landscape')
    assert.equal(h.settings['common.isCarMode'], car)
  }
})

test('disabling automatic mode restores system rotation and changing it back uses current projection', async () => {
  const h = harness({ env: { ...base, externalDisplay: true } })
  await h.initCarModeWatch()
  h.changeSetting('common.autoLandscapeOnCar', false)
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
  h.changeSetting('common.autoLandscapeOnCar', true)
  assert.equal(h.orientation(), 'landscape')
  assert.equal(h.settings['common.isCarMode'], true)
})

test('a landscape phone or a separate desktop display does not enter car mode', async () => {
  const h = harness({ env: { ...base, deskMode: true, externalDisplay: true, systemLandscape: true } })
  await h.initCarModeWatch()
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.settings['common.isCarMode'], false)
})

// RNN 7.39.2 OrientationOptions treats empty/default as missing and merges the current default.
function resolveOrientation(options, defaults) {
  const value = options.layout.orientation ?? []
  const hasValue = value.length > 0 && (value.length !== 1 || value[0] !== 'default')
  return (hasValue ? value : defaults.layout.orientation)[0] ?? 'default'
}

test('home and playback inherit the current RNN default without persisting the car lock', async () => {
  const h = harness()
  await h.initCarModeWatch()
  h.setEnv({ ...base, carMode: true })
  await h.refreshDisplayEnvironment('enter_car_mode')

  assert.equal(h.orientation(), 'landscape')
  assert.equal(h.shouldLockLandscape(), true)
  const defaults = h.options.findLast(call => call.type === 'default').option
  await h.navigationActions.pushHomeScreen()
  const home = h.options.findLast(call => call.type === 'root').root.root.stack.children[0].component.options
  h.navigationActions.pushPlayDetailScreen('home-1')
  h.runNextFrame()
  const playback = h.options.findLast(call => call.type === 'push').layout.component.options
  for (const screen of [home, playback]) {
    assert.equal(screen.layout.orientation, undefined)
    assert.equal(resolveOrientation(screen, defaults), 'landscape')
  }

  await h.refreshDisplayEnvironment('usb_detached')
  const updated = h.options.findLast(call => call.type === 'default').option
  assert.equal(h.orientation(), 'auto')
  assert.equal(h.options.some(call => call.type === 'merge'), false)
  for (const screen of [home, playback]) assert.equal(resolveOrientation(screen, updated), 'default')
})

test('a queued play-detail transition still inherits the updated default after disconnect', async () => {
  const h = harness({ env: { ...base, carMode: true } })
  await h.initCarModeWatch()
  h.navigationActions.pushPlayDetailScreen('home-1')
  await h.refreshDisplayEnvironment('usb_detached')
  h.runNextFrame()
  const playback = h.options.findLast(call => call.type === 'push').layout.component.options
  const defaults = h.options.findLast(call => call.type === 'default').option
  assert.equal(resolveOrientation(playback, defaults), 'default')
})

test('visualizer keeps its own landscape orientation when the car session ends', async () => {
  const h = harness({ env: { ...base, carMode: true } })
  await h.initCarModeWatch()
  h.navigationActions.pushVisualizerScreen('home-1')
  h.runNextFrame()
  const visualizer = h.options.findLast(call => call.type === 'push').layout.component.options
  h.enterVisualizer()
  await h.refreshDisplayEnvironment('usb_detached')
  const defaults = h.options.findLast(call => call.type === 'default').option
  assert.equal(resolveOrientation(visualizer, defaults), 'landscape')
  assert.equal(h.orientation(), 'landscape')
})
