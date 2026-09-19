import { hideDesktopLyric } from './desktopLyric'
import { exitApp as utilExitApp, setStartupThemeMode } from '@/utils/nativeModules/utils'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import { destroy as destroyPlayer } from '@/plugins/player/utils'
import { initSetting as initAppSetting } from '@/config/setting'
import { BG_TUNE_REV } from '@/core/bgTune'
import { setLanguage as applyLanguage } from '@/lang/i18n'

import settingActions from '@/store/setting/action'
import commonActions from '@/store/common/action'
import commonState, { type InitState as CommonStateType } from '@/store/common/state'
import settingState from '@/store/setting/state'

import { saveFontSize, saveViewPrevState } from '@/utils/data'
import { showPactModal as handleShowPactModal } from '@/navigation'
import { hideDesktopLyricView } from '@/utils/nativeModules/lyricDesktop'
import { log } from '@/utils/log'
import { withActivePlayDetailProfileUpdate, withGlobalPlayDetailProfileUpdate } from '@/core/playDetailProfile'
/**
 * 初始化设置
 */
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

/**
 * 更新设置
 * @param setting 新设置
 */
export const updateSetting = (setting: Partial<LX.AppSetting>) => {
  /*
    「参数调试」写入**盖章** —— 见 `core/bgTune.ts` 的 `BG_TUNE_REV`。

    读取侧 `resolveBgTune()`（`store/setting/hook.ts` 的 `useBgTune`）靠这个版本号区分
    「用户在当前版本下亲手改过的参数」与「存量设备里那一版旧默认值」；
    没盖章的存储值会被读取侧换成 `cloneOriginalTune()`（＝软件默认模糊界面参数）。

    ⚠️ 只对**真的改了值**的写入盖章：补丁里的值和 store 里现在这份不同才算用户改动。
    无差别盖章会把「原样回写同一份旧值」（初始化 / 云端同步把存储值重新应用一遍）也标成
    「用户改过的」，那串旧默认值从此被永久采信 —— 版本号失效，改多少次默认值都传不到
    设备上（2026-09-19 踩过这个坑）。
  */
  if (
    'playDetail.bgTune' in setting &&
    JSON.stringify(setting['playDetail.bgTune']) !==
      JSON.stringify(settingState.setting['playDetail.bgTune'])
  ) {
    setting = { ...setting, 'playDetail.bgTuneRev': BG_TUNE_REV }
  }
  const profiles = settingState.setting['playDetail.profiles']
  // 两个包装器互斥：播放详情页可见时按当前方向档案写，不可见时按「全局开关」写进四个档案。
  // 具体分工见 playDetailProfile.ts 里的注释。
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
  log.error('[AppExit] 主动退出', { reason: exitReason })
  if (isDestroying) {
    log.warn('[AppExit] 重复退出请求已忽略', { reason: exitReason })
    return
  }
  isDestroying = true
  void Promise.all([
    hideDesktopLyric(),
    destroyPlayer(),
    hideDesktopLyricView(),
    updateWidget('', '', '', false).catch(() => {}),
  ]).finally(() => {
    log.error('[AppExit] 清理完成，调用原生退出', { reason: exitReason })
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

/**
 * 声明「本页以整屏覆盖层形态接管界面」（如歌单详情），首页顶栏随之隐藏；
 * 组件卸载时调用 releaseFullscreenDetail 归还。传入的 navId 一般取覆盖层打开时的
 * 当前导航页 id，避免首页常驻页面在切走后仍把别的页顶栏隐藏掉。
 */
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
