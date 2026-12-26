import { markWebDAVLocalDataReady } from '@/core/sync/webdavReadiness'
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
  restoreCancelled?: true
}

let initialization: Promise<PlaybackInitialization> | undefined
let playbackSetup: Promise<LX.AppSetting> | undefined
let playerEvents: Promise<void> | undefined
let externalControl = false

export const markExternalPlaybackControl = () => {
  externalControl = true
}
export const isExternalPlaybackControl = () => externalControl

export const startForegroundAutoPlay = () => {
  if (!externalControl) play()
}

export const cancelPlaybackInitialization = () => {
  initialization = undefined
}

export const invalidatePlaybackInitialization = () => {
  cancelPlaybackInitialization()
  global.lx.playerStatus.isInitialized = false
}

const preparePlaybackSetup = () => {
  playbackSetup ??= (async () => {
    const setting = await initSetting()
    global.lx.isEnableLog = setting['common.isEnableLog'] ?? true
    global.lx.isEnableAccountLog = setting['common.isEnableAccountLog'] ?? false
    global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog'] ?? false
    global.lx.isEnableSearchLog = setting['common.isEnableSearchLog'] ?? false
    global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
    global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog'] ?? false
    await initI18n(setting)
    await initUserApi(setting)
    setApiSource(setting['common.apiSource'])
    void initMusicSdk()
    void initPlatformAccounts()
    return setting
  })().catch((error: unknown) => {
    playbackSetup = undefined
    throw error
  })
  return playbackSetup
}

const preparePlayback = () => {
  if (initialization) return initialization
  const isCurrent = () => initialization === attempt
  const attempt: Promise<PlaybackInitialization> = (async () => {
    const setting = await preparePlaybackSetup()
    const cancelled = (): PlaybackInitialization => ({ setting, restored: false, restoreCancelled: true })
    if (!isCurrent()) return cancelled()

    if (!playerEvents) {
      // An expired storage read must not own the once-per-process listener registration.
      const lists = await getUserLists(isCurrent)
      if (!isCurrent()) return cancelled()
      setUserList(lists)
      markWebDAVLocalDataReady()
      playerEvents ??= initPlayerEvents(setting).catch((error: unknown) => {
        playerEvents = undefined
        throw error
      })
    }
    await playerEvents
    if (!isCurrent()) return cancelled()
    try {
      const restored = await restorePlayInfo(isCurrent)
      return isCurrent() ? { setting, restored } : cancelled()
    } catch (error: unknown) {
      if (!isCurrent()) return cancelled()
      initialization = undefined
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
