import { initSetting } from '@/core/common'
import { initPlatformAccounts } from '@/core/platformAccount'
import { getUserLists, setUserList } from '@/core/list'
import { setApiSource } from '@/core/apiSource'
import { init as initMusicSdk } from '@/utils/musicSdk'
import { play } from '@/core/player/player'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayerEvents from './player'
import restorePlayInfo from './player/playInfo'

let initialization: Promise<{ setting: LX.AppSetting; restored: boolean }> | undefined
let initializedPlayerEvents = false
let externalControl = false

export const markExternalPlaybackControl = () => {
  externalControl = true
}
export const isExternalPlaybackControl = () => externalControl

export const startForegroundAutoPlay = () => {
  if (!externalControl) play()
}

export const invalidatePlaybackInitialization = () => {
  initialization = undefined
  global.lx.playerStatus.isInitialized = false
}

export const initializePlayback = () => {
  initialization ??= (async () => {
    const setting = await initSetting()
    global.lx.isEnableLog = setting['common.isEnableLog'] ?? true
    global.lx.isEnableAccountLog = setting['common.isEnableAccountLog'] ?? false
    global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog'] ?? false
    global.lx.isEnableSearchLog = setting['common.isEnableSearchLog'] ?? false
    global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
    global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog'] ?? false
    if (!initializedPlayerEvents) {
      await initI18n(setting)
      await initUserApi(setting)
      setApiSource(setting['common.apiSource'])
      void initMusicSdk()
      void initPlatformAccounts()
      setUserList(await getUserLists())
      await initPlayerEvents(setting)
      initializedPlayerEvents = true
    }
    const restored = await restorePlayInfo()
    return { setting, restored }
  })().catch((error: unknown) => {
    initialization = undefined
    throw error
  })
  return initialization
}
