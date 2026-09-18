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

// 本地音频代理（小爱音箱中转 QQ 等防盗链直链）：Android 端由 UtilsModule 原生实现，iOS 端待补。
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

// 小爱同步服务前台保活：常驻通知，把 App 锁死在状态栏，防止被系统后台杀掉（仅 Android 原生实现）。
export const startXiaoAiService = (): void => {
  UtilsModule.startXiaoAiService()
}
export const stopXiaoAiService = (): void => {
  UtilsModule.stopXiaoAiService()
}

// 后台轮询专用 PARTIAL_WAKE_LOCK：锁屏后保持 CPU 唤醒，保证 BackgroundTimer 定时器
// 与 fetch 请求在后台照常执行（否则锁屏即深度睡眠，推送延迟数分钟甚至不推送）。
export const acquireXiaoaiWakelock = (): void => {
  UtilsModule.acquireXiaoaiWakelock()
}
export const releaseXiaoaiWakelock = (): void => {
  UtilsModule.releaseXiaoaiWakelock()
}

// 请求忽略电池优化（Doze 白名单）：未豁免时锁屏静置一段时间后，系统会挂起网络，
// 导致后台推送被延迟到维护窗口。仅在用户主动开启小爱功能时调用，会弹出系统授权框。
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

/**
 * 底部系统栏（三键导航条 / 手势提示条）高度，单位 px。
 * 应用是 edge-to-edge 的，窗口铺到系统栏下方，底部悬浮控件需要自行让出这段高度。
 * 老版本 Debug APK 缺少该接口时返回 0（不影响手势导航设备）。
 */
export const getBottomInsetPx = async (): Promise<number> => {
  if (typeof UtilsModule.getBottomInsetPx !== 'function') return 0
  return UtilsModule.getBottomInsetPx()
}

export const onWindowSizeChange = (
  handler: (size: { width: number; height: number }) => void
): (() => void) => {
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-size-changed', (event) => {
    handler(event as { width: number; height: number })
  })

  return () => {
    eventListener.remove()
  }
}

/**
 * 订阅「底部安全区域高度变化」（物理像素）。
 * 系统导航栏显隐（隐藏小白条开关、视频全屏、导航方式切换）时由原生主动上报。
 * 老版本 Debug APK 不含该事件时只是不会触发，不影响其它逻辑。
 */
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

export const setStartupThemeMode = (mode: 'system' | 'dark' | 'light'): void => {
  UtilsModule.setStartupThemeMode(mode)
}
