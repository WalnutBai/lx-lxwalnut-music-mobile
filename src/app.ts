import '@/utils/errorHandle'
import { init as initLog } from '@/utils/log'
import { bootLog, getBootLog } from '@/utils/bootLog'
import { warmupSkia } from '@/utils/skiaWarmup'
import '@/config/globalData'
import { getFontSize } from '@/utils/data'
import { exitApp } from './utils/nativeModules/utils'
import { windowSizeTools } from './utils/windowSizeTools'
import { listenLaunchEvent, onAppLaunched } from './navigation/regLaunchedEvent'
import { tipDialog } from './utils/tools'

// --- START: CONSOLE LOG PATCH (v2) ---
if (__DEV__) {
  const originalLog = console.log
  const originalWarn = console.warn
  const originalError = console.error

  const PREFIX = '###RN_DEBUG_START###'
  const SUFFIX = '###RN_DEBUG_END###'

  const remoteLog = (type: 'log' | 'warn' | 'error', ...args: unknown[]) => {
    if (
      args.some(
        (arg) =>
          typeof arg === 'object' &&
          arg !== null &&
          'name' in arg &&
          'message' in arg &&
          arg.name === 'AbortError' &&
          arg.message === 'Aborted'
      )
    )
      return
    try {
      const payload = { type, payload: args }
      originalLog(`${PREFIX}${JSON.stringify(payload)}${SUFFIX}`)
    } catch (error) {
      originalLog('Logger Patch Error:', error)
      if (type === 'warn') originalWarn.apply(console, args)
      else if (type === 'error') originalError.apply(console, args)
      else originalLog.apply(console, args)
    }
  }

  console.log = (...args) => remoteLog('log', ...args)
  console.warn = (...args) => remoteLog('warn', ...args)
  console.error = (...args) => remoteLog('error', ...args)
}
// --- END: CONSOLE LOG PATCH (v2) ---

console.log('starting app...')
listenLaunchEvent()

let uiReady: ReturnType<typeof prepareUi> | undefined
let homeReady: ReturnType<typeof initializeHome> | undefined
const prepareUi = async () => {
  setTimeout(() => warmupSkia(), 2000)
  const [fontSize] = await Promise.all([getFontSize(), windowSizeTools.init()])
  global.lx.fontSize = fontSize
  bootLog('Font size setting loaded.')
  return import('@/navigation')
}

const initializeHome = async () => {
  void initLog()
  const { default: init } = await import('@/core/init')
  return init()
}

const startUi = async () => {
  try {
    const { init: initNavigation, navigations } = await (uiReady ??= prepareUi())
    initNavigation()
    const handlePushedHomeScreen = await (homeReady ??= initializeHome())
    bootLog('Push home screen start.')
    try {
      await navigations.pushHomeScreen()
      bootLog('Home screen pushed.')
      void handlePushedHomeScreen()
    } catch (err: any) {
      void tipDialog({ title: 'Error', message: err.message, btnText: 'Exit', bgClose: false })
        .then(() => exitApp())
    }
  } catch (err: any) {
    let boot = 'Get boot log failed.'
    try {
      boot = getBootLog()
    } catch {}
    void tipDialog({
      title: '初始化失败 (Init Failed)',
      message: `Boot Log:\n${boot}\n\n${(err.stack ?? err.message) as string}`,
      btnText: 'Exit',
      bgClose: false,
    }).then(() => exitApp())
  }
}
onAppLaunched(() => void startUi())
