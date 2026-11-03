import { StatusBar } from 'react-native'
import { initSetting, setStatusbarHeight } from '@/core/common'
import { showPactModal } from '@/navigation'
import registerPlaybackService from '@/plugins/player/service'
import initTheme from './theme'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayer from './player'
import dataInit from './dataInit'
import initSync from './sync'
import initCommonState from './common'
import initUiMode from './uiMode'
import { initDeeplink } from './deeplink'
import { setApiSource } from '@/core/apiSource'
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
import { searchLog } from '@/utils/searchLog'
import { playerLog } from '@/utils/playerLog'
import { fixCorruptedSourceFields } from '@/config/migrate'
import { initPlatformAccounts } from '@/core/platformAccount'

let isFirstPush = true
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
  if (isInited) return handlePushedHomeScreen
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  const setting = await initSetting()
  bootLog('Setting inited.')

  global.lx.isEnableLog = setting['common.isEnableLog'] ?? true
  global.lx.isEnableAccountLog = setting['common.isEnableAccountLog'] ?? false
  global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog'] ?? false
  global.lx.isEnableSearchLog = setting['common.isEnableSearchLog'] ?? false
  global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
  global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog'] ?? false
  bootLog('Log state restored.')
  void initPlatformAccounts()
  bootLog('Platform account status check started.')

  const { Navigation } = require('react-native-navigation')
  const lockLandscape = setting['common.lockLandscape']
  const { setScreenOrientation } = require('@/utils/nativeModules/utils')
  setScreenOrientation(lockLandscape ? 'landscape' : 'auto')
  Navigation.setDefaultOptions({
    layout: {
      orientation: ['portrait', 'landscape'],
    },
  })

  const keepStatusbarHeight =
    setting['common.alwaysKeepStatusbarHeight'] || setting['common.hideStatusBar']
  if (keepStatusbarHeight) {
    setStatusbarHeight(StatusBar.currentHeight ?? 0)
  }
  bootLog('Statusbar height restored.')

  searchLog.init()
  bootLog('Search Log inited.')
  playerLog.init()
  bootLog('Player Log inited.')

  await Promise.all([initTheme(setting), initI18n(setting), initUserApi(setting), initUiMode()])
  bootLog('Theme, I18n, UserApi inited.')

  setApiSource(setting['common.apiSource'])
  bootLog('Api inited.')

  registerPlaybackService()
  bootLog('Playback Service Registered.')
  await initPlayer(setting)
  bootLog('Player inited.')
  bootLog('Fix corrupted source fields start.')
  await fixCorruptedSourceFields()
  bootLog('Fix corrupted source fields done.')
  await dataInit(setting)
  bootLog('Data inited.')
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

  isInited ||= true

  return handlePushedHomeScreen
}
