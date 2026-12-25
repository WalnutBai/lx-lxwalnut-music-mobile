import { initializePlaybackForHome, startForegroundAutoPlay } from './playback'
import { StatusBar } from 'react-native'
import { setStatusbarHeight } from '@/core/common'
import { showPactModal } from '@/navigation'
import initTheme from './theme'
import dataInit from './dataInit'
import initSync from './sync'
import { triggerHomeWebDAVSync } from '@/core/sync/webdavSync'
import { waitForStartupCookieSync } from '@/core/platformAccount'
import initCommonState from './common'
import initUiMode from './uiMode'
import { initDeeplink } from './deeplink'
import commonActions from '@/store/common/action'
import settingState from '@/store/setting/state'
import { checkUpdate } from '@/core/version'
import { loadCustomVersion } from '@/core/version'
import { checkAnnouncement } from '@/core/announcement'
import { isLowAndroidVersion, getAndroidVersionWarningShown } from '@/utils/androidVersion'
import { showAndroidVersionWarningModal } from '@/navigation'
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'
import * as networkLyric from '@/core/networkLyric'
import { searchLog, playerLog } from '@/utils/log'
import { fixCorruptedSourceFields } from '@/config/migrate'

let isFirstPush = true
let webdavStarted = false
const handlePushedHomeScreen = async () => {
  await cheatTip()
  if (settingState.setting['common.isAgreePact']) {
    if (isFirstPush) {
      isFirstPush = false
      void initDeeplink()
    }
  } else {
    if (isFirstPush) isFirstPush = false
    showPactModal()
  }

  if (!webdavStarted) {
    webdavStarted = true
    void Promise.resolve(waitForStartupCookieSync()).then(triggerHomeWebDAVSync)
  }
  setTimeout(() => {
    void initSync(settingState.setting)
    bootLog('Sync service started with a delay.')
  }, 3000)
  if (settingState.setting['version.autoCheckUpdate']) {
    void loadCustomVersion().then(() => checkUpdate(false))
  } else {
    void loadCustomVersion().then(() => checkUpdate(true))
  }
  setTimeout(() => {
    try {
      void checkAnnouncement(false)
    } catch (err) {
      console.error(
        '[Announcement] Error calling checkAnnouncement:',
        err instanceof Error ? err.message : err
      )
    }
  }, 2000)
  setTimeout(() => {
    void isLowAndroidVersion().then(async (low) => {
      if (low && !(await getAndroidVersionWarningShown())) void showAndroidVersionWarningModal()
    })
  }, 2500)
  networkLyric.init()
}

let isInited = false
export default async () => {
  const { setting, restored, restoreFailure, restoreCancelled } = await initializePlaybackForHome()
  const retryPlayback = Boolean(restoreFailure || restoreCancelled)
  if (isInited) {
    if (restored && setting['player.startupAutoPlay']) startForegroundAutoPlay()
    return { handlePushedHomeScreen, retryPlayback }
  }
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  await initUiMode()
  const {
    shouldLockLandscape,
    applyLandscapeOrientation,
  } = require('@/utils/landscape') as {
    shouldLockLandscape: () => boolean
    applyLandscapeOrientation: () => boolean
  }
  applyLandscapeOrientation()
  const { Navigation } = require('react-native-navigation')
  Navigation.setDefaultOptions({
    layout: {
      orientation: shouldLockLandscape() ? ['landscape'] : [],
    },
  })

  const keepStatusbarHeight =
    setting['common.alwaysKeepStatusbarHeight'] || setting['common.hideStatusBar']
  if (keepStatusbarHeight) {
    setStatusbarHeight(StatusBar.currentHeight ?? 0)
  }
  bootLog('Statusbar height restored.')

  await initTheme(setting)
  if (restored && setting['player.startupAutoPlay']) startForegroundAutoPlay()
  await dataInit(setting)
  bootLog('Data inited.')
  bootLog('Fix corrupted source fields start.')
  await fixCorruptedSourceFields()
  bootLog('Fix corrupted source fields done.')
  await initCommonState(setting)
  bootLog('Common State inited.')

  const playlistService = require('@/core/xiaomusic/xiaomiPlaylistService')
  try {
    playlistService.initPlayMode()
  } catch {}

  try {
    const castModule = require('@/core/xiaomusic/xiaoaiCast')
    castModule.initCast()
  } catch {}

  if (setting['common.xiaoai_enabled'] || setting['common.xiaomi_keep_alive']) {
    const xiaoaiModule = require('@/core/xiaoaiService')
    if (setting['common.xiaoai_enabled']) {
      setTimeout(() => {
        try {
          xiaoaiModule.startPolling()
        } catch {}
      }, 5000)
    }
    if (setting['common.xiaomi_keep_alive']) {
      setTimeout(() => {
        try {
          void xiaoaiModule.setKeepAlive(true)
        } catch {}
      }, 3000)
    }
  }

  isInited = true

  return { handlePushedHomeScreen, retryPlayback }
}
