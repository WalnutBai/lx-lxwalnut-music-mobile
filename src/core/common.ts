import { hideDesktopLyric } from './desktopLyric'
import { exitApp as utilExitApp } from '@/utils/nativeModules/utils'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import { destroy as destroyPlayer } from '@/plugins/player/utils'
import { initSetting as initAppSetting } from '@/config/setting'
import { setLanguage as applyLanguage } from '@/lang/i18n'

import settingActions from '@/store/setting/action'
import commonActions from '@/store/common/action'
import commonState, { type InitState as CommonStateType } from '@/store/common/state'
import settingState from '@/store/setting/state'

import { saveFontSize, saveViewPrevState } from '@/utils/data'
import { showPactModal as handleShowPactModal } from '@/navigation'
import { hideDesktopLyricView } from '@/utils/nativeModules/lyricDesktop'

/**
 * 初始化设置
 */
export const initSetting = async () => {
  const setting = (await initAppSetting()).setting
  settingActions.updateSetting(setting)
  return setting
}

/**
 * 更新设置
 * @param setting 新设置
 */
export const updateSetting = (setting: Partial<LX.AppSetting>) => {
  settingActions.updateSetting(setting)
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
  console.log('Handle Exit App, Reason: ' + reason)
  if (isDestroying) return
  isDestroying = true
  void Promise.all([
    hideDesktopLyric(),
    destroyPlayer(),
    hideDesktopLyricView(),
    updateWidget('', '', '', false).catch(() => {}),
  ]).finally(() => {
    isDestroying = false
    utilExitApp()
  })
}

export const setFontSize = (size: number) => {
  commonActions.setFontSize(size)
  void saveFontSize(size)
}

export const setStatusbarHeight = (size: number) => {
  commonActions.setStatusbarHeight(size)
}

export const setComponentId = (name: keyof CommonStateType['componentIds'], id: string) => {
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
export const requestSettingDetailBack = () => {
  if (global.lx.settingDetailBackHandler?.()) return
  global.state_event.settingDetailBackRequested()
}
