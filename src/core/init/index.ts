import { initSetting, showPactModal, updateSetting } from '@/core/common'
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
  // 延迟检查公告，确保导航已就绪
  setTimeout(() => {
    console.log('[Announcement] Timer fired, calling checkAnnouncement')
    try {
      void checkAnnouncement(false)
    } catch (err) {
      console.error('[Announcement] Error calling checkAnnouncement:', err)
    }
  }, 2000)
  // 延迟检查低安卓版本兼容性警告（含调试伪装值）；只提醒一次，已提醒过则不再弹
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

  // 滑动切歌功能已隐藏到调试面板，强制关闭已开启的用户设置（避免报错，平滑迁移）
  if (setting['player.isEnableSlideSwitchSong']) {
    updateSetting({ 'player.isEnableSlideSwitchSong': false })
  }

  global.lx.isEnableLog = setting['common.isEnableLog'] ?? true
  global.lx.isEnableAccountLog = setting['common.isEnableAccountLog'] ?? false
  global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog'] ?? false
  global.lx.isEnableSearchLog = setting['common.isEnableSearchLog'] ?? false
  global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
  global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog'] ?? false
  bootLog('Log state restored.')
  void initPlatformAccounts()
  bootLog('Platform account status check started.')

  // 设置加载后，同步更新导航与原生 Activity 方向
  const { Navigation } = require('react-native-navigation')
  const lockLandscape = setting['common.lockLandscape']
  const { setScreenOrientation } = require('@/utils/nativeModules/utils')
  setScreenOrientation(lockLandscape ? 'landscape' : 'auto')
  Navigation.setDefaultOptions({
    layout: {
      orientation: ['portrait', 'landscape'],
    },
  })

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
  // 列表数据在 initPlayer 中通过 getListMusics 加载，此时调用 fixCorruptedSourceFields
  await fixCorruptedSourceFields()
  await dataInit(setting)
  bootLog('Data inited.')
  await initCommonState(setting)
  bootLog('Common State inited.')

  // 恢复小爱音箱歌单播放模式（必须在 setting 加载完成后执行）
  const playlistService = require('@/core/xiaomusic/xiaomiPlaylistService')
  try {
    playlistService.initPlayMode()
  } catch {}

  // 小爱语音点歌服务 + 前台保活
  if (setting['common.xiaoai_enabled'] || setting['common.xiaomi_keep_alive']) {
    const xiaoaiModule = require('@/core/xiaoaiService')
    // 语音点歌轮询延迟启动，确保网络和登录模块就绪
    if (setting['common.xiaoai_enabled']) {
      setTimeout(() => {
        try {
          xiaoaiModule.startPolling()
        } catch {}
      }, 5000)
    }
    // 前台保活（通知栏常驻）：用户曾开启过则必须随 App 启动重新拉起。
    // 否则锁屏后系统回收进程，语音点歌轮询（每 3s）被挂起，导致锁屏完全无法与小爱音响交互。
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
