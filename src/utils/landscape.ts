import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import {
  getDisplayEnvironment,
  onDisplayEnvironmentChange,
  setScreenOrientation,
  type DisplayEnvironment,
} from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'

let watching = false
let readVersion = 0
let castActive = false
let disconnected = false
let projectionRemovalPending = false
let lastEnvironment: DisplayEnvironment | null = null
let lastAppliedLock: boolean | undefined
let onOrientationChange: (() => void) | undefined

const hasManualLock = (): boolean => settingState.setting['common.lockLandscape'] === true

const isProjection = (env: DisplayEnvironment): boolean =>
  env.onExternalDisplay || (env.externalDisplay && !env.deskMode)

const autoEnabled = (): boolean => settingState.setting['common.autoLandscapeOnCar'] !== false

export const shouldLockLandscape = (): boolean => hasManualLock() || (autoEnabled() && castActive)

export const isLandscapeEnvironment = (): boolean =>
  lastEnvironment
    ? !!(lastEnvironment.systemLandscape || castActive || lastEnvironment.largeScreen)
    : shouldLockLandscape()

export const applyLandscapeOrientation = (): boolean => {
  const lock = shouldLockLandscape()
  setScreenOrientation(lock ? 'landscape' : 'auto')
  return lock
}

const applyEnvironment = (force = false): void => {
  // Explicit tablet/car selection owns this setting whenever the user has locked landscape.
  if (!hasManualLock()) {
    const isCarMode = autoEnabled() && castActive
    if (settingState.setting['common.isCarMode'] !== isCarMode) {
      updateSetting({ 'common.isCarMode': isCarMode })
    }
  }
  const lock = shouldLockLandscape()
  if (force || lastAppliedLock !== lock) {
    lastAppliedLock = lock
    onOrientationChange?.()
  }
}

export const refreshDisplayEnvironment = async (reason = 'manual'): Promise<void> => {
  const version = ++readVersion
  if (reason === 'usb_detached' || reason === 'exit_car_mode') {
    // Some receivers leave CAR/virtual-display state behind after the cable is gone.
    disconnected = true
    projectionRemovalPending = false
    castActive = lastEnvironment?.automotive === true
    applyEnvironment()
  } else if (reason === 'enter_car_mode' || reason === 'display_added' || reason === 'usb_attached') {
    // USB can re-arm a wired session, but entry still needs CAR or projection detection below.
    disconnected = false
    projectionRemovalPending = false
  } else if (reason === 'display_removed' && lastEnvironment && isProjection(lastEnvironment)) {
    projectionRemovalPending = true
  }
  try {
    const env = await getDisplayEnvironment()
    if (version !== readVersion) return
    const projected = isProjection(env)
    if (projectionRemovalPending && !projected) {
      disconnected = true
      projectionRemovalPending = false
    }
    lastEnvironment = env
    const detected = env.carMode || projected
    if (!detected) disconnected = false
    castActive = env.automotive || (!disconnected && detected)
    applyEnvironment(reason === 'activity_resume')
  } catch (error) {
    log.warn('[CarModeCast] read environment failed', error)
  }
}

export const initCarModeWatch = async (updateNavigationOrientation: () => void): Promise<void> => {
  if (watching) return
  watching = true
  onOrientationChange = updateNavigationOrientation

  onDisplayEnvironmentChange(({ reason }) => {
    void refreshDisplayEnvironment(reason)
  })
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    if (keys.includes('common.lockLandscape') || keys.includes('common.autoLandscapeOnCar')) {
      applyEnvironment()
    }
  })
  await refreshDisplayEnvironment('boot')
}
