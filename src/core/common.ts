import { Dimensions, InteractionManager } from 'react-native'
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

import { hideDesktopLyricView } from '@/utils/nativeModules/lyricDesktop'
import { log } from '@/utils/log'
import {
  devicePlayDetailProfileKeys, getPlayDetailProfileSettings,
  withActivePlayDetailProfileUpdate,
  withGlobalPlayDetailProfileUpdate,
} from '@/core/playDetailProfile'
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

export const updateSetting = (setting: Partial<LX.AppSetting>, origin?: 'webdav') => {
  if ('common.tx_cookie' in setting && !('common.tx_cookie_source' in setting)) {
    setting = { ...setting, 'common.tx_cookie_source': '' }
  }
  if (
    'playDetail.bgTune' in setting &&
    JSON.stringify(setting['playDetail.bgTune']) !==
      JSON.stringify(settingState.setting['playDetail.bgTune'])
  ) {
    setting = { ...setting, 'playDetail.bgTuneRev': BG_TUNE_REV }
  }
  const profiles = settingState.setting['playDetail.profiles']
  if (origin === 'webdav' && (setting['playDetail.profiles'] || setting['playDetail.style.newUI'] !== undefined)) {
    const { width, height } = Dimensions.get('window')
    const { settings } = getPlayDetailProfileSettings(
      setting['playDetail.style.newUI'] ?? settingState.setting['playDetail.style.newUI'],
      width >= height, setting['playDetail.profiles'] ?? profiles,
    )
    // Project the synchronized profile without writing back to it or touching device-local controls.
    setting = { ...Object.fromEntries(Object.entries(settings).filter(([key]) =>
      !devicePlayDetailProfileKeys.has(key))), ...setting }
  }
  settingActions.updateSetting(
    origin === 'webdav' ? setting : withActivePlayDetailProfileUpdate(
      withGlobalPlayDetailProfileUpdate(setting, profiles),
      profiles
    ),
    origin,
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
  console.log('[APP][exit] user_or_app_requested_exit', { reason: exitReason })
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

/*
  `setNavActiveId` runs inside the frame that commits the page transition, so everything it
  does synchronously is paid by that frame. `updateSetting` there used to merge the whole
  setting object, JSON-serialise it, call `setStartupThemeMode` (a native module call) and
  broadcast `configUpdated` to every mounted `useSettingValue` subscriber before the page had
  even moved.

  `common.lastOnlinePlaylistNavId` / `common.lastDriveNavId` are only read by the next nav tap
  (`getLastOnlinePlaylistNavId` / `getLastDriveNavId`) and by the drive page on mount. Keeping
  the in-memory value synchronous preserves those readers, while the merge / broadcast /
  storage write can wait for the running transition to finish. `saveViewPrevState` is already
  throttled by 1000ms, but its leading call still serialised on this frame, so it moves too.
*/
export const setNavActiveId = (id: Parameters<typeof commonActions.setNavActiveId>['0']) => {
  const previousId = commonState.navActiveId
  if (id == previousId) return
  const persistKey: 'common.lastOnlinePlaylistNavId' | 'common.lastDriveNavId' | null =
    id === 'nav_my_playlist' || id === 'nav_tx_playlist' || id === 'nav_kg_playlist'
      ? 'common.lastOnlinePlaylistNavId'
      : id === 'nav_onedrive' || id === 'nav_webdav'
        ? 'common.lastDriveNavId'
        : null
  if (persistKey) {
    // In memory only (no merge, no stringify, no broadcast): keeps the readers above correct.
    ;(settingState.setting as unknown as Record<string, unknown>)[persistKey] = id
  }
  commonActions.setNavActiveId(id)
  const shouldRecordPrev = id != 'nav_setting' && id != 'nav_play_history'
  if (shouldRecordPrev) commonActions.setLastNavActiveId(id)
  InteractionManager.runAfterInteractions(() => {
    if (persistKey) updateSetting({ [persistKey]: id } as Partial<LX.AppSetting>)
    if (shouldRecordPrev) saveViewPrevState({ id })
  })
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
  if (__DEV__) console.log(`[UI][fullscreen_count] delta=+1 nav=${navId}`)
  commonActions.requestFullscreenDetail(navId)
}
export const releaseFullscreenDetail = (navId: string) => {
  if (__DEV__) console.log(`[UI][fullscreen_count] delta=-1 nav=${navId}`)
  commonActions.releaseFullscreenDetail(navId)
}
export const requestSettingDetailBack = () => {
  if (global.lx.settingDetailBackHandler?.()) return
  global.state_event.settingDetailBackRequested()
}
