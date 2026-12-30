import { AppState, NativeEventEmitter, NativeModules } from 'react-native'

const { UtilsModule } = NativeModules

export const exitApp = (reason = 'Unknown') => UtilsModule.exitApp(reason)

export const getSupportedAbis = UtilsModule.getSupportedAbis

export const installApk = (filePath: string, fileProviderAuthority: string) =>
  UtilsModule.installApk(filePath, fileProviderAuthority)

export const screenkeepAwake = () => {
  if (global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = true
  UtilsModule.screenkeepAwake()
}
export const screenUnkeepAwake = () => {
  // console.log('screenUnkeepAwake')
  if (!global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = false
  UtilsModule.screenUnkeepAwake()
}

export const getWIFIIPV4Address = UtilsModule.getWIFIIPV4Address as () => Promise<string>

export const getUiMode = UtilsModule.getUiMode as () => Promise<number>

export interface DisplayEnvironment {
  uiMode: number
  carMode: boolean
  deskMode: boolean
  automotive: boolean
  externalDisplay: boolean
  onExternalDisplay: boolean
  extraDisplay: boolean
  systemLandscape: boolean
  largeScreen: boolean
  displayCount: number
  smallestScreenWidthDp: number
  widthDp: number
  heightDp: number
}

const DEFAULT_DISPLAY_ENVIRONMENT: DisplayEnvironment = {
  uiMode: 1,
  carMode: false,
  deskMode: false,
  automotive: false,
  externalDisplay: false,
  onExternalDisplay: false,
  extraDisplay: false,
  systemLandscape: false,
  largeScreen: false,
  displayCount: 0,
  smallestScreenWidthDp: 0,
  widthDp: 0,
  heightDp: 0,
}

export const getDisplayEnvironment = async (): Promise<DisplayEnvironment> => {
  const fn = (UtilsModule as unknown as Record<string, unknown>).getDisplayEnvironment as
    | (() => Promise<DisplayEnvironment>)
    | undefined
  if (typeof fn !== 'function') return DEFAULT_DISPLAY_ENVIRONMENT
  try {
    const env = await fn()
    return { ...DEFAULT_DISPLAY_ENVIRONMENT, ...(env ?? {}) }
  } catch {
    return DEFAULT_DISPLAY_ENVIRONMENT
  }
}

export interface DisplayEnvironmentChangeEvent {
  reason: string
  timestamp: number
}

export const onDisplayEnvironmentChange = (
  handler: (event: DisplayEnvironmentChangeEvent) => void
): (() => void) => {
  const hasEmitter =
    typeof (UtilsModule as unknown as Record<string, unknown>).addListener === 'function'
  if (!hasEmitter) return () => {}
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('display-environment-changed', (event) => {
    handler(event as DisplayEnvironmentChangeEvent)
  })

  return () => {
    eventListener.remove()
  }
}

export const startProxyServer = UtilsModule.startProxyServer as (port: number) => Promise<number>
export const stopProxyServer = UtilsModule.stopProxyServer as () => Promise<void>
export const activateProxySession = async (
  sessionId: string,
  required = false
): Promise<number> => {
  if (typeof UtilsModule.activateProxySession === 'function') {
    return UtilsModule.activateProxySession(sessionId)
  }
  if (required) throw new Error('当前 Debug APK 缺少代理会话接口，请重新安装最新 Debug APK')
  return 0
}

export const registerProxyToken = async (
  token: string,
  url: string,
  offsetSeconds = 0,
  durationSeconds = 0
): Promise<boolean> => {
  const fn = (UtilsModule as unknown as Record<string, unknown>).registerProxyToken as
    | ((t: string, u: string, o: number, d: number) => Promise<boolean>)
    | undefined
  if (typeof fn !== 'function') return false
  try {
    await fn(token, url, offsetSeconds, durationSeconds)
    return true
  } catch {
    return false
  }
}

export const startXiaoAiService = (): void => {
  UtilsModule.startXiaoAiService()
}
export const stopXiaoAiService = (): void => {
  UtilsModule.stopXiaoAiService()
}

export const acquireXiaoaiWakelock = (): void => {
  UtilsModule.acquireXiaoaiWakelock()
}
export const releaseXiaoaiWakelock = (): void => {
  UtilsModule.releaseXiaoaiWakelock()
}

export const ensureBatteryOptimizationExempt = async (): Promise<void> => {
  try {
    const ignored = await isIgnoringBatteryOptimization()
    if (!ignored) {
      await requestIgnoreBatteryOptimization()
    }
  } catch {
    /* ignore */
  }
}

export const getDeviceName = async (): Promise<string> => {
  return UtilsModule.getDeviceName().then((deviceName: string) => deviceName || 'Unknown')
}

export const isNotificationsEnabled = UtilsModule.isNotificationsEnabled as () => Promise<boolean>

export const requestNotificationPermission = async () =>
  new Promise<boolean>((resolve) => {
    let subscription = AppState.addEventListener('change', (state) => {
      if (state != 'active') return
      subscription.remove()
      setTimeout(() => {
        void isNotificationsEnabled().then(resolve)
      }, 1000)
    })
    UtilsModule.openNotificationPermissionActivity().then((result: boolean) => {
      if (result) return
      subscription.remove()
      resolve(false)
    })
  })

export const openAppUninstallActivity = async (): Promise<boolean> => {
  return UtilsModule.openAppUninstallActivity()
}

export const shareText = async (shareTitle: string, title: string, text: string): Promise<void> => {
  UtilsModule.shareText(shareTitle, title, text)
}

export const getSystemLocales = async (): Promise<string> => {
  return UtilsModule.getSystemLocales()
}

export const onScreenStateChange = (handler: (state: 'ON' | 'OFF') => void): (() => void) => {
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-state', (event) => {
    handler(event.state as 'ON' | 'OFF')
  })

  return () => {
    eventListener.remove()
  }
}
export interface XiaoaiSeekLogEvent {
  traceId: string
  stage: string
  message: string
}

export const onXiaoaiSeekLog = (handler: (event: XiaoaiSeekLogEvent) => void): (() => void) => {
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('xiaoai-seek-log', handler)
  return () => eventListener.remove()
}

export const getWindowSize = async (): Promise<{ width: number; height: number }> => {
  return UtilsModule.getWindowSize()
}

export const getCutoutLeftPx = async (): Promise<number> => {
  return UtilsModule.getCutoutLeftPx()
}

export const getBottomInsetPx = async (): Promise<number> => {
  if (typeof UtilsModule.getBottomInsetPx !== 'function') return 0
  return UtilsModule.getBottomInsetPx()
}

export const onBottomInsetChange = (handler: (px: number) => void): (() => void) => {
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('bottom-inset-changed', (event) => {
    const px = (event as { px?: number })?.px
    if (typeof px === 'number') handler(px)
  })

  return () => {
    eventListener.remove()
  }
}

export const isIgnoringBatteryOptimization = async (): Promise<boolean> => {
  return UtilsModule.isIgnoringBatteryOptimization()
}

export const requestIgnoreBatteryOptimization = async () =>
  new Promise<boolean>((resolve) => {
    let subscription = AppState.addEventListener('change', (state) => {
      if (state != 'active') return
      subscription.remove()
      setTimeout(() => {
        void isIgnoringBatteryOptimization().then(resolve)
      }, 1000)
    })
    UtilsModule.requestIgnoreBatteryOptimization().then((result: boolean) => {
      if (result) return
      subscription.remove()
      resolve(false)
    })
  })

export const adjustSystemMediaVolume = (direction: 'up' | 'down'): Promise<void> =>
  UtilsModule.adjustSystemMediaVolume(direction)

export const setScreenOrientation = (orientation: 'landscape' | 'portrait' | 'auto'): void =>
  UtilsModule.setScreenOrientation(orientation)
export const setSystemBarsHidden = (hidden: boolean): void => {
  UtilsModule.setSystemBarsHidden(hidden)
}
export const setSystemBarsVisibility = (
  navigationBarHidden: boolean,
  statusBarHidden: boolean
): void => {
  UtilsModule.setSystemBarsVisibility(navigationBarHidden, statusBarHidden)
}

/** 沉浸式全屏开关。原生侧会写入 SharedPreferences 供冷启动时 MainActivity 读取。 */
export const setImmersiveFullscreen = (enabled: boolean): void => {
  if (typeof UtilsModule.setImmersiveFullscreen !== 'function') return
  UtilsModule.setImmersiveFullscreen(enabled)
}

export const setStartupThemeMode = (mode: 'system' | 'dark' | 'light'): void => {
  UtilsModule.setStartupThemeMode(mode)
}
