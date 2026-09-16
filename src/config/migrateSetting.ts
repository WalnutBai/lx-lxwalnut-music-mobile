import { compareVer } from '@/utils'

export default (setting: any): Partial<LX.AppSetting> => {
  setting = { ...setting }

  if (compareVer(setting.version as string, '2.0') < 0) {
    setting['player.startupAutoPlay'] = setting.startupAutoPlay
    setting['player.togglePlayMethod'] = setting.player?.togglePlayMethod
    setting['player.cacheSize'] = setting.player?.cacheSize
    setting['player.timeoutExit'] = setting.player?.timeoutExit
    setting['player.timeoutExitPlayed'] = setting.player?.timeoutExitPlayed
    setting['player.isHandleAudioFocus'] = setting.player?.isHandleAudioFocus
    setting['player.isShowLyricTranslation'] = setting.player?.isShowLyricTranslation
    setting['player.isShowLyricRoma'] = setting.player?.isShowLyricRoma
    setting['player.isShowNotificationImage'] = setting.player?.isShowNotificationImage
    setting['player.isS2t'] = setting.player?.isS2t
    setting['playDetail.portrait.style.lrcFontSize'] = setting.player?.portrait?.style?.lrcFontSize
    setting['playDetail.landscape.style.lrcFontSize'] =
      setting.player?.landscape?.style?.lrcFontSize
    setting['desktopLyric.enable'] = setting.desktopLyric?.enable
    setting['desktopLyric.isLock'] = setting.desktopLyric?.isLock
    setting['desktopLyric.width'] = setting.desktopLyric?.width
    setting['desktopLyric.maxLineNum'] = setting.desktopLyric?.maxLineNum
    setting['desktopLyric.isSingleLine'] = setting.desktopLyric?.isSingleLine
    setting['desktopLyric.showToggleAnima'] = setting.desktopLyric?.showToggleAnima
    setting['desktopLyric.position.x'] = setting.desktopLyric?.position?.x
    setting['desktopLyric.position.y'] = setting.desktopLyric?.position?.y
    setting['desktopLyric.textPosition.x'] = setting.desktopLyric?.textPosition?.x
    setting['desktopLyric.textPosition.y'] = setting.desktopLyric?.textPosition?.y
    setting['desktopLyric.style.fontSize'] = setting.desktopLyric?.style?.fontSize
    setting['desktopLyric.style.opacity'] = setting.desktopLyric?.style?.opacity
    setting['list.isShowSource'] = setting.list?.isShowSource
    setting['list.isSaveScrollLocation'] = setting.list?.isSaveScrollLocation
    setting['list.addMusicLocationType'] = setting.list?.addMusicLocationType
    setting['common.themeId'] = setting.themeId
    setting['common.isAutoTheme'] = setting.isAutoTheme
    setting['common.langId'] = setting.langId
    setting['common.apiSource'] = setting.apiSource
    setting['common.shareType'] = setting.shareType
    setting['common.isAgreePact'] = setting.isAgreePact
    setting['sync.enable'] = setting.sync?.enable
    setting['theme.id'] = setting.themeId
  }

  delete setting['theme.mylistDynamicBg']
  delete setting['theme.sidebarDynamicBg']
  delete setting['theme.sidebarFollowCustomTheme']
  delete setting['theme.sidebarFollowGlobal']
  if (typeof setting['playDetail.style.newUI'] === 'boolean') {
    setting['playDetail.style.newUI'] = setting['playDetail.style.newUI'] ? 'v2' : 'v1'
  }
  if (setting['playDetail.style.newUI'] === 'v3') setting['playDetail.style.newUI'] = 'v2'
  // 背景风格已收敛为三项（跟随全局 / 真高斯模糊加渐变·提亮 / ·压暗）：
  // 旧值 palette（主色取色，已废弃）、gradient、blur 统一迁到 'global'。
  // 这里是「正向匹配」白名单，新增的枚举值天然不受影响（但 config/setting.ts 里是反向白名单，那边必须同步）。
  if (
    setting['playDetail.bgStyle'] === 'palette' ||
    setting['playDetail.bgStyle'] === 'gradient' ||
    setting['playDetail.bgStyle'] === 'blur'
  ) {
    setting['playDetail.bgStyle'] = 'global'
  }
  if (typeof setting['common.hideStatusBar'] !== 'boolean') {
    setting['common.hideStatusBar'] = setting['common.hideNavigationBar'] === true
  }

  return setting
}
