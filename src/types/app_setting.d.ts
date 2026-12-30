import type { I18n } from '@/lang/i18n'
import { NAV_ID_Type } from '@/config/constant.ts'

declare global {
  namespace LX {
    type AddMusicLocationType = 'top' | 'bottom'
    type DownloadFileNameFormat = '歌名 - 歌手' | '歌手 - 歌名' | '歌名'
    type OnlineModuleKey = 'home' | 'songlist' | 'leaderboard' | 'search'
    type OnlinePlatformId = OnlineSource | 'bilibili' | 'qs' | 'joox' | 'am'
    type OnlinePlatformVisibility = Partial<
      Record<OnlinePlatformId, Partial<Record<OnlineModuleKey, boolean>>>
    >
    type SidebarToggleId = NAV_ID_Type | 'visualizer'
    interface PlayDetailProfile {
      playbackRate: number
      lyricProgressEnabled: boolean
      lrcFontSize: number
      lyricAlign: 'center' | 'left' | 'right'
      miniLyricFontSize: number
      miniLyricAlign: 'center' | 'left' | 'right'
      coverSize: number
      coverRadius: number
      coverSpin: boolean
      showPlayerOnLyric: boolean
      showSource: boolean
      showQuality: boolean
      showAlbumName: boolean
    }

    type PlayDetailProfiles = Record<
      'v1_portrait' | 'v1_landscape' | 'v2_portrait' | 'v2_landscape',
      PlayDetailProfile
    >

    interface AppSetting {
      version: string
      'version.autoCheckUpdate': boolean
      'common.isAutoTheme': boolean
      'common.isDarkTheme': boolean

      'common.langId': I18n['locale'] | null

      /**
       * api id
       */
      'common.apiSource': string
      'common.apiSourceMode': 'global' | 'platform'
      // qs/joox/am 也能单独固定插件（插件取流），所以这里不只 LX.OnlineSource
      'common.apiSourceBySource': Partial<Record<LX.OnlineSource | 'qs' | 'joox' | 'am', string>>
      'common.amStorefront': string

      'common.shareType': 'system' | 'clipboard'

      'common.isAgreePact': boolean

      'common.autoHidePlayBar': boolean

      'common.drawerLayoutPosition': 'left' | 'right'

      'common.splitLeaderboard': boolean

      'common.isCarMode': boolean

      'common.homePageScroll': boolean

      'common.showBackBtn': boolean

      'common.showExitBtn': boolean

      'common.showSidebarFooter': boolean

      'common.useSystemFileSelector': boolean

      'common.localMusic.onlyScanFolders': boolean

      'common.localMusic.scanFolders': string[]

      'common.localMusic.blockFolders': string[]

      'common.localMusic.enableDurationFilter': boolean

      'common.localMusic.minDuration': number

      'common.localMusic.useMediaStore': boolean

      'common.localMusic.blockEnabled': boolean

      'common.wy_cookie': string
      'common.wy_serpapi_key': string
      'common.linglanApiEnabled': boolean
      'common.linglanApiUrl': string
      'common.linglanApiKey': string
      'common.tx_cookie': string
      'common.tx_cookie_source': '' | 'web' | 'native'
      'common.kg_cookie': string
      'common.customAppIconPath': string
      'common.customAppIconTransform': string
      'common.xiaomusic_did': string
      'common.xiaomusic_last_url': string
      'common.xiaomusic_last_time': number
      'common.xiaomi_cookie': string
      'common.xiaomi_service_token': string
      'common.xiaoai_enabled': boolean
      'common.xiaoai_cast': boolean
      'common.xiaomi_keep_alive': boolean

      'common.xiaomi_play_mode': 'listLoop' | 'singleLoop' | 'random'

      'common.xiaomi_auto_advance': boolean

      'common.xiaomi_advance_buffer': number

      'common.xiaomi_volume': number
      'common.xiaomusic_card_bg_opacity': number
      'common.xiaomi_default_source': 'wy' | 'tx' | 'kg' | 'kw' | 'mg'

      'common.lockLandscape': boolean

      'common.autoLandscapeOnCar': boolean

      'common.hideNavigationBar': boolean
      'common.hideStatusBar': boolean
      'common.immersiveFullscreen': boolean

      'playStats.minListenSeconds': number
      'playStats.enableOnline': boolean
      'playStats.enableLocal': boolean
      'playStats.enableWeb': boolean
      'playStats.enableXiaoai': boolean
      'common.isEnableLog': boolean
      'common.isEnableAccountLog': boolean
      'common.isEnablePlayerLog': boolean
      'common.isEnableSearchLog': boolean
      'common.isEnableSyncLog': boolean
      'common.isEnableXiaoaiLog': boolean
      'common.isEnablePluginLog': boolean
      'player.isEnableAudioFxLog': boolean

      'common.navStatus': Partial<Record<SidebarToggleId, boolean>>
      'common.sectionExpandedStatus': Record<string, boolean>

      'common.navOrder': NAV_ID_Type[]
      'common.homeFeedSource': 'wy' | 'tx' | 'kg' | 'kw' | 'mg'
      'common.myPageSource': 'local' | 'wy' | 'tx' | 'kg'
      'common.lastOnlinePlaylistNavId': 'nav_my_playlist' | 'nav_tx_playlist' | 'nav_kg_playlist'
      'common.lastDriveNavId': 'nav_onedrive' | 'nav_webdav'

      'my_page.localUserName': string
      'my_page.localUserAvatar': string

      'theme.id': string

      'theme.lightId': string

      'theme.darkId': string

      'theme.hideBgDark': boolean

      'theme.dynamicBg': boolean
      'theme.dynamicBgGlobal': boolean

      'theme.blur': number

      'theme.picOpacity': number

      'theme.customBgPicPath': string

      'theme.bottomPlayerBgOpacity': number

      'theme.bottomPlayerBgRadius': number

      'theme.searchTipOpacity': number

      'theme.fontShadow': boolean

      'theme.isLandscapeStretch': boolean

      'player.startupAutoPlay': boolean

      'player.startupPushPlayDetailScreen': boolean

      'localRec.strength': number
      'localRec.dailyN': number
      'localRec.radioN': number
      'localRec.preferFav': boolean
      'localRec.favorites': string[]
      'localRec.dislikes': string[]
      'localRec.artistWeights': Record<string, number>
      'localRec.dailyCache': { date: string; ids: string[]; salt: number } | null
      'localRec.statsOpen': boolean
      'localRec.statsRange': string
      'localRec.pageLayout': { order: string[]; sizes: Record<string, number> }

      'player.togglePlayMethod':
        | 'listLoop'
        | 'random'
        | 'list'
        | 'singleLoop'
        | 'heartbeat'
        | 'none'

      'player.playQuality': LX.Quality
      'player.playQualityMode': 'global' | 'platform'
      'player.playQualityBySource': Partial<Record<LX.OnlineSource | 'qs', LX.Quality>>
      'player.relayEnabled': boolean
      'player.relayBySource': Partial<Record<LX.OnlineSource, LX.OnlineSource | 'none'>>
      'download.quality': LX.Quality
      'download.qualityMode': 'global' | 'platform'
      'download.qualityBySource': Partial<Record<LX.OnlineSource, LX.Quality>>

      'player.isCoverCircular': boolean

      'player.floatingPlayerLeftMargin': number

      'player.floatingPlayerBottomMargin': number

      'player.volume': number

      'player.playbackRate': number

      'player.cacheSize': string

      'player.timeoutExit': string

      'player.timeoutExitPlayed': boolean

      'player.isAutoCleanPlayedList': boolean

      'player.isHandleAudioFocus': boolean

      'player.isEnableAudioPreload': boolean

      'player.isShowLyricTranslation': boolean

      'player.isShowLyricRoma': boolean

      'player.isLyricBold': boolean

      'player.isShowNotificationImage': boolean

      'player.isS2t': boolean

      'player.isShowBluetoothLyric': boolean

      'player.isEnableWordByWordLyric': boolean

      'player.isOldPlayerStyle': boolean

      'player.isFixedBottomPlayer': boolean

      'player.enableAutoToggleSource': boolean

      'player.toggleSourceMaxRetry': number

      'player.failureStrategy': string[]

      'player.enableFailureStrategy': boolean

      'player.mainProcessTimeout': string

      'player.enableCacheValidation': boolean

      'player.builtinAmApi': boolean

      'player.showBuiltinAmSwitch': boolean

      'player.debugCacheMode': 'none' | 'force-expire' | 'force-valid'

      'player.debugInjectFakeUrl': boolean

      'player.debugLyricOverlay': boolean
      'debug.showRelaySetting': boolean
      'debug.showCkRefresh': boolean

      'debug.showLiquidGlass': boolean

      'player.isEnableSoundSetting': boolean

      'player.liquidGlassEnabled': boolean

      'player.liquidGlassOpacity': number

      'player.liquidGlassShadow': number

      'player.liquidGlassStyle': 'halcyon' | 'soft' | 'flat'

      'player.liquidGlassEffect': number

      'player.liquidGlassTintOpacity': number

      'playDetail.style.align': 'center' | 'left' | 'right'

      'playDetail.style.miniLyricAlign': 'center' | 'left' | 'right'

      'playDetail.isCoverSpin': boolean

      'playDetail.isShowSource': boolean

      'playDetail.isShowQuality': boolean

      'playDetail.isShowAlbumName': boolean

      'playDetail.style.newUI': 'v1' | 'v2' | 'v3' | boolean
      'playDetail.style.coverSize': number
      'playDetail.style.coverRadius': number

      'playDetail.style.miniLyricFontSize': number
      'playDetail.isShowPlayerOnLyric': boolean
      'playDetail.vertical.style.lrcFontSize': number

      'playDetail.horizontal.style.lrcFontSize': number

      'playDetail.isShowLyricProgressSetting': boolean

      'playDetail.bgDynamic': boolean

      'playDetail.bgMaskStyle':
        | 'original'
        | 'tint'
        | 'blur'
        | 'tintBlur'
        | 'reference'
        | 'referenceBlur'

      'playDetail.bgTune': import('@/core/bgTune').BgTuneParams

      'playDetail.bgTuneRev': number

      'playDetail.profiles': PlayDetailProfiles
      'playDetail.isKeepAwake': boolean

      'desktopLyric.enable': boolean

      'desktopLyric.isLock': boolean

      'desktopLyric.width': number

      'desktopLyric.maxLineNum': number

      'desktopLyric.isSingleLine': boolean

      'desktopLyric.showToggleAnima': boolean

      'desktopLyric.position.x': number

      'desktopLyric.position.y': number

      'desktopLyric.textPosition.x': 'left' | 'center' | 'right'

      'desktopLyric.textPosition.y': 'top' | 'center' | 'bottom'

      'desktopLyric.style.fontSize': number

      'desktopLyric.style.opacity': number

      'desktopLyric.style.lyricUnplayColor': string

      'desktopLyric.style.lyricPlayedColor': string

      'desktopLyric.style.lyricShadowColor': string

      'search.isShowHotSearch': boolean

      'search.isShowHistorySearch': boolean

      'online.platformVisibility': OnlinePlatformVisibility
      'list.isClickPlaylistAdd': boolean
      'list.isClickLeaderboardAdd': boolean
      'list.isClickSearchAdd': boolean

      'list.isShowSource': boolean

      'list.isShowAlbumName': boolean

      'list.isShowCover': boolean

      'list.isSaveScrollLocation': boolean

      'list.addMusicLocationType': AddMusicLocationType

      'menu.playLater': boolean
      'menu.addTo': boolean
      'menu.share': boolean
      'menu.playMV': boolean
      'menu.songDetail': boolean
      'menu.dislike': boolean

      'menu.downloadOneDrive': boolean
      'menu.downloadWebDav': boolean
      'menu.downloadWyCloud': boolean

      'menu.moveTo': boolean
      'menu.changePosition': boolean
      'menu.changeSource': boolean

      'artistDetail.albumViewMode': 'grid' | 'list'
      'download.enable': boolean

      'download.concurrentCount': number

      'download.path': string
      'download.fileName': '歌名 - 歌手' | '歌手 - 歌名' | '歌名'

      'download.writeLyric': boolean
      'download.writeRomaLyric': boolean
      'download.writeEmbedLyric': boolean
      'download.writePicture': boolean

      'download.writeMetadata': boolean
      'download.writeAlias': boolean

      'sync.enable': boolean
      'sync.webdav.autoSync': boolean
      'sync.webdav.autoSyncFrequency': 'realtime' | 'startup' | 'daily' | 'weekly'
      'sync.webdav.lastAutoSyncDay': string
      'sync.webdav.lastAutoSyncWeek': string
      'sync.webdav.syncLists': boolean
      'sync.webdav.syncPlayStats': boolean
      'sync.webdav.syncSettings': boolean
      'sync.webdav.syncUserApis': boolean
      'sync.webdav.syncThemes': boolean
      'sync.webdav.syncImages': boolean
      'sync.webdav.syncCookies': boolean
      'sync.webdav.ignoredSettings': string[]
      'sync.webdav.ignoredSettingRevisions': Record<string, number>
      'sync.webdav.cookieIntents': Record<string, import('@/core/sync/webdavCookieIntent').WebDAVCookieIntent>
      'sync.webdav.url': string
      'sync.webdav.username': string
      'sync.webdav.password': string
      'sync.webdav.path': string
      'sync.webdav.uploadPath': string
      'sync.webdav.lastSyncTimeLists': number
    }
  }
}
