import { hideDesktopLyric } from './desktopLyric'
import { exitApp as utilExitApp, setStartupThemeMode } from '@/utils/nativeModules/utils'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import { destroy as destroyPlayer } from '@/plugins/player/utils'
import { initSetting as initAppSetting } from '@/config/setting'
import { BG_TUNE_REV } from '@/core/bgTune'
import { setLanguage as applyLanguage } from '@/lang/i18n'

import settingActions from '@/store/setting/action'
import commonActions from '@/store/common/action'
import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'
import { COMPONENT_IDS } from '@/config/constant'

import { saveFontSize, saveViewPrevState } from '@/utils/data'
import { showPactModal as handleShowPactModal } from '@/navigation'
import { hideDesktopLyricView } from '@/utils/nativeModules/lyricDesktop'
import { log } from '@/utils/log'
import { withActivePlayDetailProfileUpdate, withGlobalPlayDetailProfileUpdate } from '@/core/playDetailProfile'
export const initSetting = async () => {
  const setting = (await initAppSetting()).setting
  settingActions.updateSetting(setting)
  const mode = setting['common.isAutoTheme']
    ? 'system'
    : setting['common.isDarkTheme']
      ? 'dark'
      : 'light'
  setStartupThemeMode(mode)
  return setting
}

export const updateSetting = (setting: Partial<LX.AppSetting>) => {
  if (
    'playDetail.bgTune' in setting &&
    JSON.stringify(setting['playDetail.bgTune']) !==
      JSON.stringify(settingState.setting['playDetail.bgTune'])
  ) {
    setting = { ...setting, 'playDetail.bgTuneRev': BG_TUNE_REV }
  }
  const profiles = settingState.setting['playDetail.profiles']
  settingActions.updateSetting(
    withActivePlayDetailProfileUpdate(
      withGlobalPlayDetailProfileUpdate(setting, profiles),
      profiles
    )
  )
  const nextSetting = { ...settingState.setting, ...setting }
  const mode = nextSetting['common.isAutoTheme']
    ? 'system'
    : nextSetting['common.isDarkTheme']
      ? 'dark'
      : 'light'
  setStartupThemeMode(mode)
}

export const setLanguage = (locale: Parameters<typeof applyLanguage>[0]) => {
  updateSetting({ 'common.langId': locale })
  global.state_event.languageChanged(locale)
  requestAnimationFrame(() => {
    applyLanguage(locale)
  })
}

let isDestroying = false
export const exitApp = (reason: string) => {
  const exitReason = reason || 'Unknown'
  console.log('[AppExit] 用户/应用主动退出', { reason: exitReason })
  log.info(`APP app_exit reason=${exitReason}`)
  if (isDestroying) {
    log.warn(`APP exit_request_ignored reason=conflict action=skip`)
    return
  }
  isDestroying = true
  void Promise.all([
    hideDesktopLyric(),
    destroyPlayer(),
    hideDesktopLyricView(),
    updateWidget('', '', '', false).catch(() => {}),
  ]).finally(() => {
    isDestroying = false
    utilExitApp(exitReason)
  })
}

export const setFontSize = (size: number) => {
  commonActions.setFontSize(size)
  void saveFontSize(size)
}

export const setStatusbarHeight = (size: number) => {
  commonActions.setStatusbarHeight(size)
}

export const setComponentId = (name: COMPONENT_IDS, id: string) => {
  commonActions.setComponentId(name as any, id)
}
export const removeComponentId = (id: string) => {
  commonActions.removeComponentId(id)
}

export const setNavActiveId = (id: Parameters<typeof commonActions.setNavActiveId>['0']) => {
  const previousId = commonState.navActiveId
  if (id == previousId) return
  if (id === 'nav_my_playlist' || id === 'nav_tx_playlist' || id === 'nav_kg_playlist') {
    updateSetting({ 'common.lastOnlinePlaylistNavId': id })
  } else if (id === 'nav_onedrive' || id === 'nav_webdav') {
    updateSetting({ 'common.lastDriveNavId': id })
  }
  commonActions.setNavActiveId(id)
  if (id != 'nav_setting' && id != 'nav_play_history') {
    commonActions.setLastNavActiveId(id)
    saveViewPrevState({ id })
  }
}

export const getLastOnlinePlaylistNavId = () =>
  settingState.setting['common.lastOnlinePlaylistNavId']

export const getLastDriveNavId = () => settingState.setting['common.lastDriveNavId']

export const setBgPic = (pic: string | null) => {
  commonActions.setBgPic(pic)
}
export const setPlaylistTitle = (title: string | null) => {
  commonActions.setPlaylistTitle(title)
}
export const setSettingDetailTitle = (title: string | null) => {
  commonActions.setSettingDetailTitle(title)
}

export const requestFullscreenDetail = (navId: string) => {
  commonActions.requestFullscreenDetail(navId)
}
export const releaseFullscreenDetail = (navId: string) => {
  commonActions.releaseFullscreenDetail(navId)
}
export const requestSettingDetailBack = () => {
  if (global.lx.settingDetailBackHandler?.()) return
  global.state_event.settingDetailBackRequested()
}
