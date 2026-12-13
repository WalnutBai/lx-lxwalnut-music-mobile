import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import {
  getDisplayEnvironment,
  onDisplayEnvironmentChange,
  setScreenOrientation,
  type DisplayEnvironment,
} from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'

/*
  Orientation policy shared by boot, the navigation default options and the car-mode watcher.

  Precedence:
    1. `common.lockLandscape` - the user pinned landscape, nothing overrides it.
    2. `common.autoLandscapeOnCar` - switch to landscape while an external/car display is attached,
       and back to auto once it detaches.
    3. otherwise `auto`, so the system decides.
*/

let watching = false
let lastCarMode = false
let lastEnvironment: DisplayEnvironment | null = null

const readSetting = <T extends keyof LX.AppSetting>(key: T, fallback: LX.AppSetting[T]): LX.AppSetting[T] => {
  const value = settingState.setting[key]
  return (value === undefined ? fallback : value) as LX.AppSetting[T]
}

export const shouldLockLandscape = (): boolean => readSetting('common.lockLandscape', false) === true

const carModeOf = (env: DisplayEnvironment): boolean => env.carMode || env.automotive

const isLandscapeEnvOf = (env: DisplayEnvironment): boolean =>
  env.systemLandscape || carModeOf(env) || env.externalDisplay || env.largeScreen

/** Synchronous snapshot of the last known display environment. */
export const isLandscapeEnvironment = (): boolean => {
  if (lastEnvironment) return isLandscapeEnvOf(lastEnvironment)
  return readSetting('common.isCarMode', false) === true
}

const syncCarModeFlag = (carMode: boolean, reason: string): void => {
  if (carMode === lastCarMode) return
  lastCarMode = carMode
  updateSetting({ 'common.isCarMode': carMode })
  log.info('[CarModeCast] car mode', carMode, 'reason', reason)
}

export const applyLandscapeOrientation = (): boolean => {
  const lock = shouldLockLandscape()
  if (lock) {
    setScreenOrientation('landscape')
    return true
  }
  const autoOnCar = readSetting('common.autoLandscapeOnCar', true) !== false
  const carMode = lastCarMode || readSetting('common.isCarMode', false) === true
  setScreenOrientation(autoOnCar && carMode ? 'landscape' : 'auto')
  return false
}

const applyEnvironment = (env: DisplayEnvironment, reason: string): void => {
  const carMode = carModeOf(env)
  syncCarModeFlag(carMode, reason)
  if (shouldLockLandscape()) {
    setScreenOrientation('landscape')
    return
  }
  const autoOnCar = readSetting('common.autoLandscapeOnCar', true) !== false
  if (!autoOnCar) {
    setScreenOrientation('auto')
    return
  }
  setScreenOrientation(carMode ? 'landscape' : 'auto')
}

export const refreshDisplayEnvironment = async (reason = 'manual'): Promise<void> => {
  try {
    const env = await getDisplayEnvironment()
    lastEnvironment = env
    applyEnvironment(env, reason)
  } catch (error) {
    log.warn('[CarModeCast] read environment failed', error)
  }
}

export const initCarModeWatch = async (): Promise<void> => {
  if (watching) return
  watching = true

  await refreshDisplayEnvironment('boot')

  onDisplayEnvironmentChange((event) => {
    void refreshDisplayEnvironment(event.reason)
  })

  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    const affectsOrientation =
      keys.includes('common.lockLandscape') || keys.includes('common.autoLandscapeOnCar')
    if (!affectsOrientation) return
    if (shouldLockLandscape()) {
      setScreenOrientation('landscape')
      return
    }
    void refreshDisplayEnvironment('setting')
  })
}
