import { initSetting } from '@/core/common'
import { initPlatformAccounts } from '@/core/platformAccount'
import { getUserLists, setUserList } from '@/core/list'
import { setApiSource } from '@/core/apiSource'
import { init as initMusicSdk } from '@/utils/musicSdk'
import { play } from '@/core/player/player'
import { bootLog } from '@/utils/bootLog'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayerEvents from './player'
import restorePlayInfo from './player/playInfo'

type PlaybackInitialization = {
  setting: LX.AppSetting
  restored: boolean
  restoreFailure?: { error: unknown }
}

let initialization: Promise<PlaybackInitialization> | undefined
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

const preparePlayback = () => {
  if (initialization) return initialization
  const attempt: Promise<PlaybackInitialization> = (async () => {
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
    try {
      return { setting, restored: await restorePlayInfo() }
    } catch (error: unknown) {
      if (initialization === attempt) initialization = undefined
      return { setting, restored: false, restoreFailure: { error } }
    }
  })().catch((error: unknown) => {
    if (initialization === attempt) initialization = undefined
    throw error
  })
  initialization = attempt
  return attempt
}

export const initializePlayback = async () => {
  const result = await preparePlayback()
  if (result.restoreFailure) throw result.restoreFailure.error
  return result
}

export const initializePlaybackForHome = async () => {
  const result = await preparePlayback()
  if (result.restoreFailure) {
    bootLog(`Saved playback restore failed: ${String(result.restoreFailure.error)}`)
  }
  return result
}
