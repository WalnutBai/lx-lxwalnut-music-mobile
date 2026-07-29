import { initSetting, showPactModal } from '@/core/common'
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
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'
import * as networkLyric from '@/core/networkLyric'
import { searchLog } from '@/utils/searchLog'
import { playerLog } from '@/utils/playerLog'
import { fixCorruptedSourceFields } from '@/config/migrate'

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
    void initSync(settingState.setting);
    bootLog('Sync service started with a delay.');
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
  global.lx.isEnableSyncLog = setting['common.isEnableSyncLog'] ?? false
  global.lx.isEnableUserApiLog = setting['common.isEnableUserApiLog'] ?? false
  bootLog('Log state restored.')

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

  await Promise.all([
    initTheme(setting),
    initI18n(setting),
    initUserApi(setting),
    initUiMode(),
  ])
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

  // 自动启动小爱语音点歌服务
  if (setting['common.xiaoai_enabled']) {
    const { startPolling } = require('@/core/xiaoaiService')
    // 延迟启动，确保网络和登录模块就绪
    setTimeout(() => {
      try { startPolling() } catch {}
    }, 5000)
  }

  isInited ||= true

  return handlePushedHomeScreen
}
