import AsyncStorage from '@react-native-async-storage/async-storage'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import { carLog as fileCarLog } from '@/utils/log'
import {
  getDisplayEnvironment,
  getUiMode,
  onDisplayEnvironmentChange,
  setScreenOrientation,
  type DisplayEnvironment,
} from '@/utils/nativeModules/utils'

/**
 * 车机 / 投屏自动进入车机模式（横屏样式），断开后自动恢复手机竖屏。
 *
 * 设计参考仓库 v26.09.20：那一版启动时用 getUiMode() 读取
 * UI_MODE_TYPE_CAR(3) 自动识别车机，且完全不主动干预屏幕方向，投屏协议
 * 把 Activity 置横屏后由 Dimensions 自动切换横屏 UI。26.11.28 起改成
 * 「手动设置 + 主动方向控制」，该能力丢失。
 *
 * 退出判定不能只靠环境信号：vivo JoviInCar / 百度 CarLife 断开后，部分机型
 * UiModeManager 仍返回 CAR、虚拟 Display 也不移除，而且我们主动锁的
 * SCREEN_ORIENTATION_LANDSCAPE 会让 Configuration.orientation 一直是横屏，
 * 形成「自己锁横屏 -> 判定仍在车机 -> 不解锁」的死循环。
 *
 * 因此本模块改为：
 * 1) 会话状态持久化（AsyncStorage）：进程被回收后冷启动仍知道车机模式是
 *    自动写入的，不会被误判为用户手动设置而无法恢复；
 * 2) 进入靠环境信号，退出靠「确定断开事件」（USB 拔线 / EXIT_CAR_MODE /
 *    外屏移除 / 手机回到竖屏），不依赖 UiModeManager 是否复位；
 * 3) 断开后先释放方向锁把控制权交还系统，再观察系统真实方向；
 * 4) 恢复后一段时间内抑制自动进入，并把残留的 CAR 信号标记为不可信，
 *    直到观察到它复位或收到 ENTER_CAR_MODE / display_added 才重新武装。
 */
const SESSION_KEY = 'lx.carmode.cast.session.v1'

const DEFAULT_ENVIRONMENT: DisplayEnvironment = {
  uiMode: 1, // Configuration.UI_MODE_TYPE_NORMAL
  carMode: false,
  deskMode: false,
  automotive: false,
  externalDisplay: false,
  extraDisplay: false,
  systemLandscape: false,
  largeScreen: false,
  currentDisplayId: 0,
  onExternalDisplay: false,
  displayCount: 0,
  usbConnected: false,
  usbPlugged: false,
  usbPersisted: false,
  smallestScreenWidthDp: 0,
  widthDp: 0,
  heightDp: 0,
}

let environment: DisplayEnvironment = DEFAULT_ENVIRONMENT

// 项目未扩展 globalThis 的 lx 声明（全库既有类型噪音），此处做一次窄化断言。
const lx = (global as unknown as {
  lx: { isCarMode: boolean; isLandscapeEnvironment: boolean }
}).lx

interface SavedCarSettings {
  lockLandscape: boolean
  isCarMode: boolean
  autoLandscapeOnCar: boolean
}

interface CastSession {
  active: boolean
  saved: SavedCarSettings | null
  enteredAt: number
}

let session: CastSession = { active: false, saved: null, enteredAt: 0 }
let sessionLoaded = false
let watchInitialized = false
let reconcilePending: Promise<void> | null = null
/** 是否由本模块主动 setScreenOrientation('landscape') 过。 */
let nativeOrientationLocked = false
let userTookOverDuringCast = false
/** 恢复后一段时间不再自动进入，避免残留信号 / 事件抖动来回切换。 */
let autoEnterSuppressedUntil = 0
/** 断开后 UiModeManager 可能仍返回 CAR，把该信号视为残留直到观察到复位。 */
let carModeSignalTrusted = true
/**
 * 恢复后的保护：系统已回到竖屏时，不再把残留的 CAR / 虚拟 Display 信号
 * 算作车机投屏。重新连接时系统会再次把 Activity 置横屏，或发出
 * ENTER_CAR_MODE / display_added，保护随即解除。
 */
let postExitGuard = false
let disconnectGraceUntil = 0
/** 本次断开序列是否由 USB 拔线 / EXIT_CAR_MODE 这类确定信号触发。 */
let hardDisconnectActive = false
let recheckTimers: Array<ReturnType<typeof setTimeout>> = []
/** 冷启动补检测定时器（覆盖投屏信号晚于 JS 首次探测就绪的窗口）。 */
let initRecheckTimers: Array<ReturnType<typeof setTimeout>> = []
let probeInFlight = false
/**
 * 常驻投屏轮询：车机桌面点击图标拉起 APP 时，onResume/onNewIntent 事件与
 * JS listener 的时序无法保证，冷启动重采样也只覆盖前 6.5 秒。这里用低频
 * 轮询兜底——USB 连着车机期间，只要 APP 在前台且未处于自动车机会话，就会
 * 被检测并进入车机模式，不依赖任何一次性事件的到达时机。
 */
let carPollTimer: ReturnType<typeof setInterval> | null = null
const CAR_POLL_INTERVAL = 2000
/** 轮询运行计数，供诊断面板验证常驻轮询是否真正启动。 */
let carPollTicks = 0
let lastCarPollAt = 0

/** 可能表示「投屏断开」的事件（需进一步试探确认）。 */
const DISCONNECT_REASONS = new Set([
  'usb_detached',
  'exit_car_mode',
  'display_removed',
  'dimensions_portrait',
  // 投屏可能在后台断开而广播未被 JS 消费；回前台时释放方向锁试探一次。
  'appstate_active',
])
/** 物理上确定断开的事件：USB 数据线拔出 / 系统明确退出 CAR 模式。 */
const HARD_DISCONNECT_REASONS = new Set(['usb_detached', 'exit_car_mode'])

const CAR_LOG_TAG = '[CarModeCast]'
/**
 * 车机投屏诊断日志同时输出到控制台与应用日志文件。
 * 日志文件可在「数据管理 → 日志」开启总开关与「车机投屏诊断日志」后查看 / 复制，
 * 便于反馈投屏时屏幕不适配（例如误判为平板横屏、未进入车机模式）的问题。
 */
const carLog = (...args: unknown[]): void => {
  console.log(CAR_LOG_TAG, ...args)
  fileCarLog.info(...args)
}
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 读取持久化的自动车机会话（冷启动 / 进程被回收后的恢复依据）。 */
const loadSession = async (): Promise<void> => {
  if (sessionLoaded) return
  sessionLoaded = true
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as CastSession
    if (parsed && parsed.active === true && parsed.saved) {
      session = parsed
      carLog('restored persisted car session', parsed)
    } else {
      await AsyncStorage.removeItem(SESSION_KEY)
    }
  } catch (err) {
    carLog('load session failed', err instanceof Error ? err.message : err)
  }
}

const persistSession = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch (err) {
    carLog('persist session failed', err instanceof Error ? err.message : err)
  }
}

const clearPersistedSession = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(SESSION_KEY)
  } catch {
    // 存储不可用时退化为内存状态，不影响本次恢复
  }
}

export const getLandscapeEnvironment = (): DisplayEnvironment => environment

/**
 * 车机连接的最强物理判据：USB 数据线。JoviInCar / 百度 CarLife 走 USB 投屏，
 * 镜像模式下 UiMode / 外屏 / 方向都可能完全不变，但 USB 一定连着。
 * 手机冷启动与车机桌面点击拉起走的是同一根线，用它作统一判据。
 */
const isUsbCarConnected = (): boolean =>
  environment.usbConnected || environment.usbPlugged || environment.usbPersisted

/** 是否为「投屏/车机」场景（用于自动进入车机 UI 模式，不含单纯大屏）。 */
export const isCarCastEnvironment = (): boolean => {
  if (Date.now() < autoEnterSuppressedUntil) return false
  // USB 连着车机时不接受恢复保护拦截：拔线才是确定断开信号，插着线期间
  // 无论从手机还是车机桌面拉起 APP，都应按车机模式处理。
  if (
    postExitGuard &&
    !isUsbCarConnected() &&
    !environment.systemLandscape &&
    !environment.automotive &&
    !environment.largeScreen
  ) {
    return false
  }
  return (
    environment.automotive ||
    (carModeSignalTrusted && environment.carMode) ||
    environment.deskMode ||
    environment.externalDisplay ||
    environment.extraDisplay ||
    // 手机上冷启动时窗口在默认屏；从车机桌面点击图标拉起时窗口可能直接
    // 落在外接屏，这是明确的「由车机侧发起」信号，不能漏掉。
    environment.onExternalDisplay ||
    // 车机投屏走 USB 数据线：手机冷启动 / 车机桌面点击拉起都连着同一根线，
    // 这条信号对两种启动方式一致，是统一的车机判据。
    isUsbCarConnected()
  )
}

/** 是否应自动横屏（含平板大屏）。 */
export const isLandscapeEnvironment = (): boolean =>
  isCarCastEnvironment() || environment.largeScreen

/** 统一的方向决策入口：用户手动强制横屏优先，其次车机/投屏自动横屏。 */
export const shouldLockLandscape = (): boolean => {
  if (settingState.setting['common.lockLandscape']) return true
  if (settingState.setting['common.autoLandscapeOnCar'] === false) return false
  return isLandscapeEnvironment()
}

/**
 * 读取原生显示环境。getDisplayEnvironment() 内部已读取 UiModeManager 的
 * CAR 状态；仅当原生接口整体不可用时退回 26.09.20 的 getUiMode() 口径，
 * 避免旧实现里「getUiMode()==3 无条件覆盖」把断开后残留的 CAR 钉死。
 */
export const detectLandscapeEnvironment = async (): Promise<DisplayEnvironment> => {
  let env: DisplayEnvironment | null = null
  try {
    env = await getDisplayEnvironment()
  } catch (err) {
    carLog('detect failed', err instanceof Error ? err.message : err)
  }
  if (!env) {
    let uiMode = 1
    try {
      uiMode = await getUiMode()
    } catch {
      // 老版本原生模块可能没有该接口
    }
    env = { ...DEFAULT_ENVIRONMENT, uiMode, carMode: uiMode === 3 }
  }
  // 原生快照读不到 CAR 时，补一次 26.09.20 的 getUiMode() 口径。
  // 仅在无自动会话、且未进入断开流程时信任它，避免断开后的残留 CAR 误触发。
  const nativeCarMode = env.carMode
  let legacyApplied = false
  if (!nativeCarMode && !session.active && carModeSignalTrusted) {
    try {
      const legacyUiMode = await getUiMode()
      if (legacyUiMode === 3) {
        env = { ...env, uiMode: 3, carMode: true }
        legacyApplied = true
      }
    } catch {
      // 老版本原生模块可能没有该接口
    }
  }
  environment = env
  // 观察到原生 CAR 状态确实复位，恢复对该信号的信任。
  if (!nativeCarMode) carModeSignalTrusted = true
  // 所有投屏信号都消失后，环境已干净，解除恢复保护。
  if (
    !nativeCarMode &&
    !environment.deskMode &&
    !environment.externalDisplay &&
    !environment.extraDisplay
  ) {
    postExitGuard = false
  }
  lx.isCarMode = isCarCastEnvironment()
  lx.isLandscapeEnvironment = isLandscapeEnvironment()
  // 屏幕适配诊断：附带 RN 窗口/物理屏尺寸与布局判定所用尺寸，
  // 用于区分「车机模式横屏」与「平板/普通横屏」两种布局（截图对比所示问题）。
  let screenDiag: Record<string, unknown> = {}
  try {
    const { Dimensions } = require('react-native') as typeof import('react-native')
    const win = Dimensions.get('window')
    const screen = Dimensions.get('screen')
    const { windowSizeTools } = require('@/utils/windowSizeTools') as typeof import('@/utils/windowSizeTools')
    const uiSize = windowSizeTools.getSize()
    screenDiag = {
      win: `${Math.round(win.width)}x${Math.round(win.height)}`,
      screen: `${Math.round(screen.width)}x${Math.round(screen.height)}`,
      winLandscape: win.width / win.height > 1.2,
      ui: `${Math.round(uiSize.width)}x${Math.round(uiSize.height)}`,
      uiLandscape: uiSize.width / uiSize.height > 1.2,
    }
  } catch {}
  carLog('env', {
    uiMode: environment.uiMode,
    car: environment.carMode,
    nativeCar: nativeCarMode,
    legacyApplied,
    carTrusted: carModeSignalTrusted,
    desk: environment.deskMode,
    automotive: environment.automotive,
    externalDisplay: environment.externalDisplay,
    extraDisplay: environment.extraDisplay,
    systemLandscape: environment.systemLandscape,
    largeScreen: environment.largeScreen,
    currentDisplayId: environment.currentDisplayId,
    onExternalDisplay: environment.onExternalDisplay,
    displayCount: environment.displayCount,
    usbConnected: environment.usbConnected,
    usbPlugged: environment.usbPlugged,
    usbPersisted: environment.usbPersisted,
    swDp: environment.smallestScreenWidthDp,
    wDp: environment.widthDp,
    hDp: environment.heightDp,
    carCastEnv: isCarCastEnvironment(),
    landscapeEnv: isLandscapeEnvironment(),
    sessionActive: session.active,
    manualLock: settingState.setting['common.lockLandscape'],
    settingCarMode: settingState.setting['common.isCarMode'],
    autoOn: settingState.setting['common.autoLandscapeOnCar'] !== false,
    screenDiag,
  })
  return environment
}

/** 把方向控制权交还系统（SCREEN_ORIENTATION_UNSPECIFIED）。 */
const releaseOrientationToSystem = (): void => {
  setScreenOrientation('auto')
  nativeOrientationLocked = false
}

const forceLockLandscape = (): void => {
  setScreenOrientation('landscape')
  nativeOrientationLocked = true
}

/**
 * 把判断结果同步到原生 Activity 的 requestedOrientation。
 * 非车机环境且我们没有主动锁过方向时不干预，保持 26.09.20 的跟随系统行为。
 */
export const applyLandscapeOrientation = (): boolean => {
  const lock = shouldLockLandscape()
  if (lock) {
    forceLockLandscape()
  } else if (nativeOrientationLocked) {
    releaseOrientationToSystem()
  }
  carLog('apply native orientation', { lock, nativeOrientationLocked })
  return lock
}

/** 同步 RNN 各屏 orientation（延迟 require 规避与 navigation 的循环依赖）。 */
const applyRnnOrientationToAll = (): void => {
  try {
    const nav = require('@/navigation') as { applyOrientationToAll: () => void }
    nav.applyOrientationToAll()
  } catch (err) {
    carLog('apply RNN orientation failed', err instanceof Error ? err.message : err)
  }
}

const clearRecheckTimers = (): void => {
  recheckTimers.forEach((timer) => clearTimeout(timer))
  recheckTimers = []
}

/** 断开后多次重采样，覆盖系统延迟撤销投屏方向 / UiMode 延迟复位的情况。 */
const scheduleDisconnectRechecks = (): void => {
  clearRecheckTimers()
  const delays = [600, 1800, 3200, 5200]
  delays.forEach((ms, index) => {
    recheckTimers.push(
      setTimeout(() => {
        void reconcileCastCarMode('disconnect_recheck_' + index)
      }, ms)
    )
  })
}

const clearInitRecheckTimers = (): void => {
  initRecheckTimers.forEach((timer) => clearTimeout(timer))
  initRecheckTimers = []
}

/**
 * 冷启动补检测：投屏往往在系统启动阶段就已建立，JS 首次探测时 UiMode /
 * 虚拟屏 / Activity 方向可能都还没就绪，而且此后不会再有「变化」事件。
 * 用一组短间隔重采样覆盖该窗口；只处理「尚未自动进入」和「残留会话待确认」
 * 两种情况，不干扰正在进行的断开恢复流程。
 */
const scheduleInitRechecks = (): void => {
  clearInitRecheckTimers()
  const delays = [300, 900, 1800, 3000, 4500, 6500]
  delays.forEach((ms, index) => {
    initRecheckTimers.push(
      setTimeout(() => {
        void reconcileCastCarMode(
          session.active ? `init_session_recheck_${index}` : `init_recheck_${index}`
        )
      }, ms)
    )
  })
}

/** 写入「强制横屏 → 车机」并记录恢复基线。 */
const enterAutoCarMode = async (): Promise<void> => {
  const setting = settingState.setting
  session = {
    active: true,
    saved: {
      lockLandscape: setting['common.lockLandscape'],
      isCarMode: setting['common.isCarMode'],
      autoLandscapeOnCar: setting['common.autoLandscapeOnCar'],
    },
    enteredAt: Date.now(),
  }
  userTookOverDuringCast = false
  autoEnterSuppressedUntil = 0
  carModeSignalTrusted = true
  postExitGuard = false
  disconnectGraceUntil = 0
  clearRecheckTimers()
  clearInitRecheckTimers()
  await persistSession()
  settingActions.updateSetting({
    'common.lockLandscape': true,
    'common.isCarMode': true,
  })
  lx.isCarMode = true
  carLog('ENTERED auto car mode', {
    saved: session.saved,
    enteredAt: new Date().toISOString(),
    uiMode: environment.uiMode,
    usbConnected: isUsbCarConnected(),
    displayed: `${setting['common.isCarMode']}/${setting['common.lockLandscape']}`,
  })
  applyLandscapeOrientation()
  applyRnnOrientationToAll()
  // 进入会话时立即尝试把 UI 尺寸切到横屏（若 window 尚未变为外接横屏，
  // 后续轮询会补上），避免用户看到 2 秒竖屏样式。
  syncCarModeWindowSize()
}

/**
 * 退出自动车机模式：还原用户原设置、清除持久会话、把方向交还系统。
 * 系统会在投屏真的结束后回到竖屏，RNN 空 orientation 保证不把竖屏重置。
 */
const exitAutoCarMode = async (reason: string): Promise<void> => {
  const saved = session.saved
  session = { active: false, saved: null, enteredAt: 0 }
  userTookOverDuringCast = false
  disconnectGraceUntil = 0
  hardDisconnectActive = false
  clearRecheckTimers()
  clearInitRecheckTimers()
  autoEnterSuppressedUntil = Date.now() + 30000
  carModeSignalTrusted = !environment.carMode
  postExitGuard = true
  await clearPersistedSession()

  const current = settingState.setting
  const weStillOwn =
    current['common.lockLandscape'] === true && current['common.isCarMode'] === true
  if (weStillOwn && saved) {
    settingActions.updateSetting({
      'common.lockLandscape': saved.lockLandscape,
      'common.isCarMode': saved.isCarMode,
    })
    carLog('EXITED auto car mode, restored original settings', saved, reason)
  } else {
    carLog('EXITED auto car mode (settings not owned, keep user values)', {
      reason,
      currentLock: current['common.lockLandscape'],
      currentIsCar: current['common.isCarMode'],
      saved,
    })
  }
  lx.isCarMode = settingState.setting['common.isCarMode']
  lx.isLandscapeEnvironment = false
  // 关键：无条件释放自锁的横屏，让系统决定方向（断开 -> 竖屏）。
  releaseOrientationToSystem()
  applyRnnOrientationToAll()
  carLog('EXIT DONE, orientation returned to system', {
    reason,
    exitedAt: new Date().toISOString(),
    isCarModeNow: settingState.setting['common.isCarMode'],
    lockLandscapeNow: settingState.setting['common.lockLandscape'],
    uiMode: environment.uiMode,
    usbConnected: isUsbCarConnected(),
  })
}

/**
 * 断开试探：先释放我们锁的方向，等待系统给出真实方向。
 * 系统回到竖屏 => 确认断开并恢复；系统仍强制横屏 => 投屏还在，锁回横屏。
 * 物理 USB 拔线 / EXIT_CAR_MODE 在采样后期无条件恢复，不受 UiMode 残留影响。
 */
const probeAndExit = async (reason: string, recheckIndex: number): Promise<void> => {
  if (probeInFlight) return
  probeInFlight = true
  try {
    releaseOrientationToSystem()
    await delay(450)
    await detectLandscapeEnvironment()
    const systemPortrait = !environment.systemLandscape && !environment.largeScreen
    // USB 还连着 = 投屏仍在进行（镜像模式下手机可能本来就是竖屏），
    // 此时不能仅凭 systemPortrait 判断开，否则车机点击拉起后会被误退出。
    const usbStill = isUsbCarConnected()
    const stillProjected =
      usbStill ||
      environment.automotive ||
      (environment.systemLandscape &&
        (environment.externalDisplay ||
          environment.extraDisplay ||
          environment.carMode ||
          environment.deskMode))
    // 采样第 3 次（约 3.2s）后，USB 已拔 / 系统已退出 CAR，视为确定断开。
    const decisive = hardDisconnectActive && recheckIndex >= 2
    carLog('disconnect probe', {
      reason,
      recheckIndex,
      systemPortrait,
      usbStill,
      stillProjected,
      decisive,
      carCastEnv: isCarCastEnvironment(),
    })
    // 确定断开信号（拔线 / EXIT_CAR_MODE 已确认）总能退出；
    // 否则只在 USB 也不连、系统回竖屏时才退出（避免车机镜像下误退）。
    if (
      decisive ||
      (!usbStill && (systemPortrait || (!stillProjected && !isCarCastEnvironment())))
    ) {
      await exitAutoCarMode(reason)
    } else {
      forceLockLandscape()
      carLog('projection still active, re-locked landscape')
    }
  } finally {
    probeInFlight = false
  }
}

const doReconcileCarMode = async (reason: string): Promise<void> => {
  await loadSession()
  const cleanReason = reason.replace(/^native:/, '').replace(/^config:/, '')
  const isRecheck = cleanReason.startsWith('disconnect_recheck_')
  const isInitRecheck = cleanReason.startsWith('init_recheck_')
  const isInitSessionRecheck = cleanReason.startsWith('init_session_recheck_')
  const recheckIndex = isRecheck
    ? Number(cleanReason.slice('disconnect_recheck_'.length)) || 0
    : -1
  const baseReason = isRecheck ? 'disconnect_recheck' : cleanReason

  await detectLandscapeEnvironment()
  const setting = settingState.setting
  const autoOn = setting['common.autoLandscapeOnCar'] !== false
  let isCarEnv = isCarCastEnvironment()

  // 重新连接信号：解除恢复后的抑制，允许再次自动进入。
  // 从车机桌面点击 APP 时 APP 从后台拉起（singleTask onResume/onNewIntent），
  // RN 的 AppState 未必产生 active 变化，因此原生在 onResume 主动补发
  // activity_resume；只要该时刻能看到任一车机信号，就说明投屏确实还在，
  // 必须把上次断开留下的 30s 抑制 / postExitGuard 清掉。
  // 冷启动/回前台重采样同样纳入：拉起瞬间信号常未就绪，重采样那一刻才到位。
  const anyCastSignal =
    environment.carMode ||
    environment.deskMode ||
    environment.automotive ||
    environment.externalDisplay ||
    environment.extraDisplay ||
    environment.onExternalDisplay ||
    isUsbCarConnected() ||
    environment.systemLandscape
  const isResumeReason =
    baseReason === 'appstate_active' || baseReason === 'activity_resume'
  const canRearm = isResumeReason || isInitRecheck || isInitSessionRecheck
  if (
    baseReason === 'enter_car_mode' ||
    baseReason === 'display_added' ||
    baseReason === 'usb_attached' ||
    (canRearm && anyCastSignal)
  ) {
    autoEnterSuppressedUntil = 0
    carModeSignalTrusted = true
    postExitGuard = false
    hardDisconnectActive = false
    disconnectGraceUntil = 0
    // 撤销上一次断开流程残留的重采样：否则 probeAndExit 会在随后把刚
    // 解除的状态重新判为断开，又设回 30s 抑制，车机点击拉起再次进不去。
    clearRecheckTimers()
    // 抑制解除后必须重算，否则本轮仍拿着被抑制时的旧结论，车机点击拉起会漏掉一次。
    isCarEnv = isCarCastEnvironment()
    carLog('car connect signal observed, auto-enter re-armed', cleanReason)
  }

  carLog('reconcile', {
    reason,
    isCarEnv,
    autoOn,
    manualLock: setting['common.lockLandscape'],
    settingCarMode: setting['common.isCarMode'],
    sessionActive: session.active,
    userTookOverDuringCast,
    suppressed: Date.now() < autoEnterSuppressedUntil,
    postExitGuard,
    carTrusted: carModeSignalTrusted,
    carCastEnv: isCarCastEnvironment(),
    landscapeEnv: isLandscapeEnvironment(),
  })

  if (!session.active) {
    // 未处于自动车机会话：仅在明确车机环境、自动开关打开、无手动锁时进入。
    // 冷启动重采样时额外自愈一种残留状态：强制横屏开着但车机设置没跟上
    // （上次投屏中进程被杀、退出流程没跑完），这种也应补进自动车机模式。
    const residualLock =
      setting['common.lockLandscape'] === true && setting['common.isCarMode'] !== true
    if (
      isCarEnv &&
      autoOn &&
      (!setting['common.lockLandscape'] || (isInitRecheck && residualLock))
    ) {
      await enterAutoCarMode()
    } else if (isInitRecheck) {
      carLog('init recheck: no auto enter', {
        isCarEnv,
        autoOn,
        manualLock: setting['common.lockLandscape'],
        residualLock,
      })
    } else if (isResumeReason && !isCarEnv) {
      // 车机桌面点击拉起时，Activity 恢复 / AppState 回前台那一刻外接屏 /
      // UiMode 可能还没就绪。安排与冷启动相同的一轮重采样，避免这一次事件
      // 成为唯一机会而漏判；重采样在 canRearm 白名单内，信号一到位即进入。
      carLog('resume without car signal, scheduling rechecks', cleanReason)
      scheduleInitRechecks()
    }
    return
  }

  // 已处于自动车机会话。
  if (!autoOn || userTookOverDuringCast) {
    await exitAutoCarMode('setting:' + reason)
    return
  }

  // 冷启动且带着未结束的会话：方向锁尚未由本次进程施加，但 UiMode /
  // 虚拟屏 / Activity 方向也可能还没就绪。不能凭 systemLandscape 立即判断开，
  // 否则会清会话 + 30s 抑制，之后没有任何事件就再也不会自动进入。
  // 先保留会话，交给冷启动重采样确认。
  if (reason === 'init') {
    const anyCastSignal =
      environment.carMode ||
      environment.deskMode ||
      environment.automotive ||
      environment.externalDisplay ||
      environment.extraDisplay ||
      environment.largeScreen ||
      isUsbCarConnected() ||
      environment.systemLandscape
    if (anyCastSignal) {
      carLog('init: persisted car session with cast signal, keep', { isCarEnv })
    } else {
      carLog('init: no cast signal yet, defer session decision to rechecks')
    }
    scheduleInitRechecks()
    return
  }

  // 冷启动重采样确认残留会话：所有车机信号都消失才认定为断开。
  if (isInitSessionRecheck) {
    const anyCastSignal =
      environment.carMode ||
      environment.deskMode ||
      environment.automotive ||
      environment.externalDisplay ||
      environment.extraDisplay ||
      environment.largeScreen ||
      isUsbCarConnected() ||
      environment.systemLandscape
    if (!anyCastSignal) {
      await exitAutoCarMode('init_recheck_disconnected')
    } else {
      carLog('init session recheck: cast still present, keep', { isCarEnv })
    }
    return
  }

  const hardDisconnect = HARD_DISCONNECT_REASONS.has(baseReason) || isRecheck
  if (hardDisconnect) {
    if (isRecheck) {
      await probeAndExit(reason, recheckIndex)
      return
    }
    // 首次收到确定断开信号：先释放方向锁让系统有机会回竖屏，并安排多次重采样。
    hardDisconnectActive = true
    disconnectGraceUntil = Date.now() + 12000
    scheduleDisconnectRechecks()
    releaseOrientationToSystem()
    carLog('hard disconnect signal, scheduled rechecks', cleanReason)
    return
  }

  const disconnectCandidate =
    DISCONNECT_REASONS.has(baseReason) || Date.now() < disconnectGraceUntil
  if (disconnectCandidate) {
    if (!isRecheck) scheduleDisconnectRechecks()
    await probeAndExit(reason, recheckIndex)
    return
  }

  // 普通事件（配置变化、AppState 回前台、设置变更等）：只做环境复核。
  if (!isCarEnv) {
    await exitAutoCarMode('env_left:' + reason)
    return
  }
  carLog('keep auto car mode', { reason, isCarEnv })
}

/**
 * 串行化，避免连续事件并发重入。
 * 注意：不能直接丢弃并发事件。车机桌面点击拉起时 onResume / AppState /
 * display_changed / config_changed 几乎同时到达，若只处理第一个并把其余
 * 全部吞掉，真正带有车机信号的那个事件就永远不会被处理。这里记录待处理
 * reason，当前处理完后补跑最新一个。
 */
let pendingReasons: string[] = []
export const reconcileCastCarMode = async (reason: string): Promise<void> => {
  if (reconcilePending) {
    if (!pendingReasons.includes(reason)) pendingReasons.push(reason)
    return reconcilePending
  }
  reconcilePending = (async () => {
    await doReconcileCarMode(reason)
    while (pendingReasons.length) {
      const queued = pendingReasons.splice(0)
      // 只跑最后一个（状态最新），避免重复执行同一串事件。
      await doReconcileCarMode(queued[queued.length - 1])
    }
  })().finally(() => {
    reconcilePending = null
  })
  return reconcilePending
}

/**
 * 常驻投屏轮询：弥补「车机桌面点击拉起」路径的事件时序缺口。
 * 只要 USB 投屏线连着、自动开关打开、用户未手动锁横屏，就进入车机模式；
 * 拔线/EXIT_CAR_MODE 由既有断开流程负责退出，轮询不会把状态锁死。
 */
/**
 * 把 RN 真实窗口横竖同步到 windowSizeTools（决定 Home 用 Horizontal/Vertical）。
 *
 * 投屏到车机外接屏时：Dimensions.get('window') 变成横屏外接窗口，但
 * windowSizeTools 在 init() 时记录的是 Dimensions.get('screen')（手机物理屏，
 * 恒竖屏），且 configChanges 拦截方向变化导致 Dimensions change 事件可能不触发，
 * 于是 UI 一直按竖屏渲染、车机侧边栏不出现。这里用轮询主动校正。
 */
const syncCarModeWindowSize = (): void => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Dimensions, PixelRatio } = require('react-native') as typeof import('react-native')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { windowSizeTools } = require('@/utils/windowSizeTools') as typeof import('@/utils/windowSizeTools')
    const win = Dimensions.get('window')
    if (!win.width || !win.height) return
    const uiSize = windowSizeTools.getSize()
    if (!uiSize.width || !uiSize.height) return
    const winHorizontal = win.width / win.height > 1.2
    const uiHorizontal = uiSize.width / uiSize.height > 1.2

    // 原生 Configuration 是投屏显示尺寸的权威来源。CarLife+ 投屏切换时
    // RN Dimensions 可能继续停留在手机竖屏（实测 win 360x766 而原生
    // 724x373），此时必须以原生尺寸同步 UI，否则车机横屏会显示成竖屏布局。
    // 仅在车机会话中生效，避免普通手机旋转时的短暂方向差误触发。
    const nativeW = environment.widthDp
    const nativeH = environment.heightDp
    const nativeUsable = session.active && nativeW > 0 && nativeH > 0
    const nativeHorizontal = nativeUsable && nativeW / nativeH > 1.2
    const nativeMismatch = nativeUsable && nativeHorizontal !== winHorizontal

    // 车机会话中，CarLife+ 切换虚拟屏时 RN window 与原生 configuration 都会
    // 短暂回到手机竖屏（实测 714x428 -> 360x766 持续约 6 秒后恢复）。此时若
    // 按竖屏读数把 UI 基准拉回竖屏，车机横屏上会出现“显示比例放大/布局错乱”，
    // 且要等原生横屏事件到达才恢复。只要仍在车机会话中、设置了车机模式、
    // 且 UI 已是横屏基准，任何竖屏读数（来自 win 或 native）都视为瞬态抖动，
    // 保持当前横屏基准不变。断开投屏时 session 退出，锁定自然解除，UI 正常回竖屏。
    const carSessionLock =
      session.active && settingState.setting['common.isCarMode'] && uiHorizontal
    if (carSessionLock && (!winHorizontal || !nativeHorizontal)) {
      carLog('ignore transient portrait reading during car session', {
        window: `${Math.round(win.width)}x${Math.round(win.height)}`,
        ui: `${Math.round(uiSize.width)}x${Math.round(uiSize.height)}`,
        native: `${Math.round(nativeW)}x${Math.round(nativeH)}`,
        winHorizontal,
        nativeHorizontal,
      })
      return
    }

    // CarLife+ 投屏会改变 density：RN screen 被缩到 427x256，而真实窗口是
    // 714x428。windowSizeTools 若以 screen 初始化，横竖方向虽一致，UI 仍
    // 会按缩水尺寸布局（卡片数/侧栏错乱）。因此除方向校正外，尺寸严重
    // 不符（>25%）时同样按真实窗口纠正。普通手机 screen 与 window 差 <5%，
    // 不会误触发。
    let targetW = win.width
    let targetH = win.height
    if (nativeMismatch) {
      // 与 windowSizeTools.init 保持同一基准：原生窗口的横竖/宽高比保留，
      // 但最短边归一到手机基准（screen 短边，缩水时回退 360），
      // 否则原生投屏窗口短边偏大（如 428）会把字体/图标放大约 20%。
      const screen = Dimensions.get('screen')
      const screenShort = Math.min(screen.width, screen.height)
      const baseShort = screenShort >= 300 ? screenShort : 360
      const nativeShort = Math.min(nativeW, nativeH)
      const k = nativeShort > 0 ? baseShort / nativeShort : 1
      targetW = nativeW * k
      targetH = nativeH * k
    }
    const sizeMismatch =
      Math.abs(targetW - uiSize.width) > targetW * 0.25 ||
      Math.abs(targetH - uiSize.height) > targetH * 0.25
    if (!nativeMismatch && winHorizontal === uiHorizontal && !sizeMismatch) return
    // 幂等：以 RN 真实窗口为准（原生方向冲突时以原生为准）。投屏建立时把
    // UI 拉到横屏；断开后 window 回到竖屏，同样会把 UI 拉回竖屏。
    // 不额外加车机会话条件，否则断开后信号消失反而无法回切竖屏。
    windowSizeTools.setWindowSize(targetW, targetH)
    let screenStr = ''
    try {
      const screen = Dimensions.get('screen')
      screenStr = `${Math.round(screen.width)}x${Math.round(screen.height)}`
    } catch {}
    carLog('sync window size to cast window', {
      reason: nativeMismatch
        ? 'native_orientation_mismatch'
        : winHorizontal !== uiHorizontal
          ? 'orientation'
          : 'size_mismatch',
      window: `${Math.round(win.width)}x${Math.round(win.height)}`,
      target: `${Math.round(targetW)}x${Math.round(targetH)}`,
      screen: screenStr,
      scale: win.scale,
      prevUi: `${Math.round(uiSize.width)}x${Math.round(uiSize.height)}`,
      nowUi: `${Math.round(windowSizeTools.getSize().width)}x${Math.round(windowSizeTools.getSize().height)}`,
      winLandscape: winHorizontal,
      uiLandscape: uiHorizontal,
      nativeWdp: environment.widthDp,
      nativeHdp: environment.heightDp,
      pixelRatio: PixelRatio.get(),
      fontScale: PixelRatio.getFontScale(),
      isCarMode: lx.isCarMode,
      sessionActive: session.active,
    })
  } catch (err) {
    carLog('sync window size failed', err instanceof Error ? err.message : err)
  }
}

const startCarModePolling = (): void => {
  if (carPollTimer) return
  carPollTimer = setInterval(() => {
    carPollTicks++
    lastCarPollAt = Date.now()
    // 无论是否已在车机会话中，都主动校正 UI 尺寸（投屏时 Dimensions change
    // 事件不可靠，这是让 Home 切到横屏侧边栏布局的关键兜底）。
    syncCarModeWindowSize()
    // 正在处理其他事件时跳过，避免与 reconcile 并发。
    if (reconcilePending) return
    // 只在 APP 处于前台时检测，避免后台耗电与误判。
    try {
      const { AppState } = require('react-native') as typeof import('react-native')
      if (AppState.currentState !== 'active') return
    } catch {
      // 取不到 AppState 时仍继续（老版本兼容）
    }
    void (async () => {
      // 已在自动车机会话中，无需重复进入。
      if (session.active) return
      const setting = settingState.setting
      if (setting['common.autoLandscapeOnCar'] === false) return
      if (setting['common.lockLandscape']) return
      try {
        await detectLandscapeEnvironment()
        // 诊断实证：车机桌面点击拉起时，外接屏 / USB / 系统方向都可能是
        // 晚于 APP 拉起才就绪。因此这里用综合判据而非单看 USB：只要任一
        // 投屏信号（外屏、USB、车机 UiMode、系统横屏 + 多屏）到位就进入。
        // 注意 isCarCastEnvironment() 内部受抑制窗口影响，需先清抑制再算。
        const rawCastSignal =
          environment.carMode ||
          environment.deskMode ||
          environment.automotive ||
          environment.externalDisplay ||
          environment.extraDisplay ||
          environment.onExternalDisplay ||
          isUsbCarConnected() ||
          (environment.systemLandscape && environment.displayCount > 1)
        if (rawCastSignal) {
          autoEnterSuppressedUntil = 0
          carModeSignalTrusted = true
          postExitGuard = false
          hardDisconnectActive = false
          clearRecheckTimers()
          // 抑制清除后重算，避免本轮仍拿着旧结论漏进入。
          if (isCarCastEnvironment()) {
            carLog('poll: cast signal active, entering auto car mode', {
              external: environment.externalDisplay,
              extra: environment.extraDisplay,
              usb: isUsbCarConnected(),
              landscape: environment.systemLandscape,
              displayCount: environment.displayCount,
            })
            await enterAutoCarMode()
          }
        }
      } catch (err) {
        carLog('poll detect failed', err instanceof Error ? err.message : err)
      }
    })()
  }, CAR_POLL_INTERVAL)
}

/**
 * 初始化投屏车机模式监听：
 * 1) 首次判定（先连车机再冷启动 App，或断开后进程重启的恢复）；
 * 2) 原生 UiMode / CAR_MODE / USB 拔线 / 外屏变化事件；
 * 3) AppState 回 active 补检、Dimensions 变竖屏检测；
 * 4) 设置变更事件（识别用户在投屏期间手动接管）。
 */
export const initCarModeWatch = async (): Promise<void> => {
  if (watchInitialized) return
  watchInitialized = true

  await reconcileCastCarMode('init')
  // 首次探测时投屏信号可能尚未就绪，补一组冷启动重采样。
  // 已进入 / 已确认断开时，对应流程会清理这些定时器。
  scheduleInitRechecks()

  try {
    const offNative = onDisplayEnvironmentChange((event) => {
      carLog('native display event', {
        reason: event.reason || 'unknown',
        at: new Date().toISOString(),
      })
      void reconcileCastCarMode('native:' + (event.reason || 'unknown'))
    })
    void offNative
    carLog('registered native display environment listener')
  } catch (err) {
    carLog('register native display listener failed', err instanceof Error ? err.message : err)
  }

  try {
    const { AppState } = require('react-native') as typeof import('react-native')
    AppState.addEventListener('change', (state) => {
      if (state === 'active') void reconcileCastCarMode('appstate_active')
    })
  } catch (err) {
    carLog('register AppState listener failed', err instanceof Error ? err.message : err)
  }

  try {
    const { Dimensions } = require('react-native') as typeof import('react-native')
    const handler = (dims: any): void => {
      if (dims && dims.window && dims.window.width < dims.window.height && session.active) {
        void reconcileCastCarMode('native:dimensions_portrait')
      }
    }
    const subscription = Dimensions.addEventListener('change', handler)
    void subscription
  } catch (err) {
    carLog('register Dimensions listener failed', err instanceof Error ? err.message : err)
  }

  const handleConfigUpdated = (
    keys: Array<keyof LX.AppSetting>,
    updatedSetting: Partial<LX.AppSetting>
  ): void => {
    const watched = keys.filter(
      (key: keyof LX.AppSetting) =>
        key === 'common.lockLandscape' ||
        key === 'common.isCarMode' ||
        key === 'common.autoLandscapeOnCar'
    )
    if (!watched.length) return
    if (session.active) {
      const mismatch =
        (keys.includes('common.lockLandscape') && updatedSetting['common.lockLandscape'] === false) ||
        (keys.includes('common.isCarMode') && updatedSetting['common.isCarMode'] === false)
      if (mismatch) {
        userTookOverDuringCast = true
        carLog('detected user takeover during cast', watched)
      }
    }
    void reconcileCastCarMode('config:' + watched.join(','))
  }
  global.state_event.on('configUpdated', handleConfigUpdated)

  // 关键修复：此前 startCarModePolling 只定义未调用，导致车机桌面点击
  // 拉起时「信号晚到」的兜底完全失效。真机诊断证实：拉起瞬间 disp=1、
  // usbPlug=false、竖屏，投屏信号在数秒后才就绪，一次性事件与 6.5s
  // 重采样都可能错过。常驻前台轮询保证信号一到位就进入车机模式。
  startCarModePolling()
}
