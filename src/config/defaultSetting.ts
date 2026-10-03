import { SIDEBAR_NAV_IDS } from './constant'
import { createDefaultPlayDetailProfiles } from '@/core/playDetailProfile'
import { cloneOriginalTune } from '@/core/bgTune'

const defaultSetting: LX.AppSetting = {
  /*
    ⚠️ 2026-09-27 再 +1 到 '2.8'：列表里的「歌手名·专辑名」后缀功能已整体移除
    （在线列表 / 我的列表 / 播放列表三处消费点全部删除），`list.isShowAlbumName`
    默认值同步改为 false，并让存量设备跟上（`config/setting.ts` 的 `initSetting`
    里 `compareVer(version,'2.8') < 0` 直接落位 false —— 该键已无界面开关，
    用户改不了，拉回 false 不会覆盖任何用户意愿）。
    注意与 `playDetail.isShowAlbumName`（播放详情页歌名下方的专辑名，四套档案、
    播放详情设置弹窗里可开关）是两个不同的键，后者不受影响。

    ⚠️ 2026-09-27 再 +1 到 '2.7'：把存量设备上残留的 `'list.isClickPlayList': false`
    统一拉到 true。该键 2026-09-08（148067c）引入时默认 **false**，2026-09-19（9751a04）
    把默认改成 **true**（「点击歌曲自动切换播放列表」，bilibili 多P集成为歌单的点击
    入口也走它），但当时**没加迁移** —— `mergeSetting` 对已存在的键只保留存储值，
    凡在 09-08 之后启动过的设备都已把 false 落盘，默认值翻转对它们完全无效，
    表现为「点了 bilibili 多P视频不进分P歌单、直接播放了」。
    迁移见 `config/setting.ts` 的 `initSetting`（`compareVer(version,'2.7') < 0` 且
    存储值为 false 才改写；用户在 2.7 之后手动关掉的不再被覆写 —— 幂等）。

    ⚠️ 2026-09-20 +1 到 '2.5'：把「软件默认主题」由「月里嫦娥」(`mid_autumn`) 改为
    「乌漆嘛黑」(`ming`，原名「青出于黑」)，并让存量设备跟上（`config/setting.ts` 的
    `initSetting` 里 `compareVer(version,'2.5') < 0` **且** `theme.id` 仍等于旧默认
    `'mid_autumn'` 才改写 —— 用户自己选过的任何主题一律不动，只跟随「从未改过主题」的设备）。

    ⚠️ 2026-09-20 +1 到 '2.4'：把竖屏新UI（`v2_portrait` 档案）的
    「歌词字体大小」默认值 200 → 250、「封面显示大小」默认值 100 → 150，
    并让存量设备跟上（`config/setting.ts` 的 `initSetting` 里
    `compareVer(version,'2.4') < 0` **且** 值仍等于旧默认才改写 —— 用户自己拖过的值不动）。
    只有竖屏新UI这一套档案改，v1 竖屏与两套横屏维持原值。

    ⚠️ 2026-09-19 +1 到 '2.3'：把「底层播放器背景不透明度」的默认值 55 → 95，
    并让存量设备跟上（`config/setting.ts` 的 `initSetting` 里 `compareVer(version,'2.3') < 0`
    **且** 值仍等于旧默认 55 才改写 —— 用户自己拖过的值不动）。

    更早的 '2.2'：不是又一次值域变更，而是为了**识别并撤销** 2.1。
    2.1 那次把两个「背景不透明度」由 0–100 收窄成 0–20（默认 60 → 12），
    同日按用户要求回退 —— 用户真正要改的是两处「模糊度」。
    已经启动过一次的设备，值已被 /5 折算、`setting.version` 也被写成了 '2.1'，
    所以 `config/setting.ts` 的 `initSetting` 用 `version === '2.1'` 精准挑出这批设备
    并 ×5 还原（语义等价：12/20 = 60/100）。新装设备与从未跑过 2.1 的设备都不会命中。
  */
  version: '2.8',
  'version.autoCheckUpdate': true,
  'common.isAutoTheme': false,
  'common.isDarkTheme': false,
  'common.langId': null,
  'common.apiSource': '',
  'common.apiSourceMode': 'global',
  'common.apiSourceBySource': {},
  'common.shareType': 'system',
  'common.isAgreePact': true,
  'common.autoHidePlayBar': true,
  'common.drawerLayoutPosition': 'left',
  'common.isCarMode': false,
  'common.homePageScroll': true,
  'common.showBackBtn': false,
  'common.showExitBtn': true,
  'common.useSystemFileSelector': true,
  'common.localMusic.onlyScanFolders': false,
  'common.localMusic.scanFolders': [],
  'common.localMusic.blockFolders': [],
  'common.localMusic.enableDurationFilter': true,
  'common.localMusic.minDuration': 60,
  'common.localMusic.useMediaStore': true,
  'common.localMusic.blockEnabled': false,
  'common.wy_cookie': '',
  'common.wy_serpapi_key': '',
  'common.tx_cookie': '',
  'common.kg_cookie': '',
  'common.xiaomusic_last_url': '',
  'common.xiaomusic_last_time': 0,
  'common.xiaomi_cookie': '',
  'common.xiaomi_service_token': '',
  'common.xiaoai_enabled': false,
  'common.xiaomi_keep_alive': false,
  'common.xiaomi_play_mode': 'listLoop',
  'common.xiaomi_auto_advance': true,
  'common.xiaomi_advance_buffer': 2,
  'common.xiaomusic_card_bg_opacity': 45,
  'common.xiaomi_default_source': 'wy',
  'common.alwaysKeepStatusbarHeight': true,
  'common.lockLandscape': false,
  'common.hideNavigationBar': false,
  'common.hideStatusBar': false,
  'common.isEnableLog': false,
  'common.isEnableAccountLog': false,
  'common.isEnablePlayerLog': false,
  'common.isEnableSearchLog': false,
  'common.isEnableSyncLog': false,
  'common.isEnableXiaoaiLog': false,
  'common.isEnablePluginLog': false,
  'debug.enableQishui': false,
  'debug.showRelaySetting': false,
  'debug.showPlaybackIdentity': false,
  // 「凭证续期调试」：开启后调试面板「实验功能」区显示登录凭证手动续期操作。
  // 登录凭证在应用启动时自动续期，此项仅供调试使用。
  'debug.showCkRefresh': false,
  // 「实验功能」：是否在播放详情页设置弹窗的「背景风格」分组里，展开那块「高级设置」。
  // 它同时控制两块内容 ——「背景蒙版」（封面主色 / 参考蒙版 / 加强模糊）与「参数调试」面板；
  // 两者都是「调功能」的量（偶尔调一次），常驻会把「背景风格」「跟随全局」
  // 「不透明度」「模糊度」这些日常开关挤出视口，所以默认收起、按需展开。
  // ⚠️ 与 'playDetail.bgTune'.enabled 是两件事：后者才决定是否接管渲染链，
  // 收起面板不会关掉正在生效的参数。
  'debug.showBgAdvanced': false,

  // 听歌统计自定义配置
  'playStats.minListenSeconds': 5,
  'playStats.enableOnline': true,
  'playStats.enableLocal': true,
  'playStats.enableWeb': true,
  'playStats.enableXiaoai': true,

  'common.navStatus': {
    nav_songlist: true,
    nav_top: true,
    nav_love: true,
    nav_my_playlist: true,
    nav_onedrive: true,
    nav_xiaoai: true,
    nav_local_music: true,
  },

  'common.navOrder': [...SIDEBAR_NAV_IDS],

  'common.lastOnlinePlaylistNavId': 'nav_my_playlist',
  'common.lastDriveNavId': 'nav_onedrive',

  'common.sectionExpandedStatus': {
    setting_player: true,
    setting_play_strategy: true,
    setting_lyricDesktop: true,
    setting_download: true,
    setting_theme: true,
    setting_player_layout: true,
    setting_source_manage: true,
    setting_source_test: true,
    setting_sync: true,
    setting_search: true,
    setting_list: true,
    setting_basic: true,
    setting_other: true,
    setting_backup: true,
    setting_about: true,
    setting_version: true,
    setting_basic_nav_menu: true,
    setting_basic_source_user_api: true,
    setting_equalizer: true,
    setting_audiofx: true,
    setting_sound: true,
  },

  'player.startupAutoPlay': false,
  'player.startupPushPlayDetailScreen': false,
  'player.togglePlayMethod': 'listLoop',
  'player.playQuality': 'flac',
  'player.playQualityMode': 'global',
  'player.playQualityBySource': {
    kw: '320k',
    kg: '320k',
    tx: '320k',
    wy: '320k',
    mg: '320k',
    qs: '320k',
  },
  'player.relayEnabled': false,
  'player.relayBySource': {
    kw: 'none',
    kg: 'none',
    tx: 'none',
    wy: 'none',
    mg: 'none',
    qs: 'none',
  },
  'player.isCoverCircular': true,
  'player.isSwipeToShowPlaylist': true,
  // 悬浮底栏位置调节：左边距只收左边缘（右侧不动），下边距抬高整个悬浮窗
  'player.floatingPlayerLeftMargin': 0,
  'player.floatingPlayerBottomMargin': 0,
  'player.volume': 1,
  'player.playbackRate': 1,
  'player.cacheSize': '1024',
  'player.timeoutExit': '',
  'player.timeoutExitPlayed': true,
  'player.isAutoCleanPlayedList': false,
  'player.isHandleAudioFocus': true,
  'player.isEnableAudioPreload': false,
  'player.isShowLyricTranslation': true,
  'player.isShowLyricRoma': false,
  // 歌词加粗：开启后歌词页所有行统一加粗（含翻译行）
  'player.isLyricBold': false,
  'player.isShowNotificationImage': true,
  'player.isS2t': false,
  'player.isShowBluetoothLyric': false,
  'player.isEnableWordByWordLyric': false,
  'player.isOldPlayerStyle': true,
  // 底部播放器布局：false=悬浮胶囊（覆盖内容，列表靠 SAFE_HEIGHT padding 让位），true=旧版固定布局（流式占位）
  'player.isFixedBottomPlayer': false,
  'player.enableAutoToggleSource': false,
  'player.toggleSourceMaxRetry': 3,
  'player.enableFailureStrategy': false,
  // 链接获取等待时长（秒）：主流程向插件索取播放链接的超时，同时也是同源重取单次的兜底超时
  'player.mainProcessTimeout': '8',
  'player.failureStrategy': ['lowerQuality', 'togglePlatform', 'playNext', 'toggleSource'],
  'player.enableCacheValidation': false,
  'player.debugCacheMode': 'none',
  'player.debugInjectFakeUrl': false,
  'player.isEnableSoundSetting': false,
  'player.isEnableAudioFxLog': false,
  // 液态玻璃（真折射，Android 13+；LE Music 同款效果）。默认关闭，用户在播放设置里自行开启。
  // opacity=玻璃本体不透明度（0~100），shadow=阴影强度（0~200，缩放投影浓度/大小/下移），
  // style=折射预设（halcyon 标准折射 / soft 柔和折射 / flat 纯净模糊）
  'player.liquidGlassEnabled': false,
  'player.liquidGlassOpacity': 100,
  'player.liquidGlassShadow': 100,
  'player.liquidGlassStyle': 'halcyon',
  'playDetail.isKeepAwake': false,
  'playDetail.forceRenderScript': false,

  'playDetail.isCoverSpin': true,
  'playDetail.isShowPlayerOnLyric': true,
  'playDetail.isShowSource': true,
  'playDetail.isShowQuality': true,
  'playDetail.isShowAlbumName': true,
  'playDetail.style.newUI': true,
  'playDetail.style.align': 'center',
  'playDetail.style.miniLyricAlign': 'center',
  // 竖屏新UI的默认值（真正生效的是 `playDetail.profiles.v2_portrait.coverSize`，
  // 本键只是它的镜像，由 `core/playDetailProfile.ts` 在进入/旋转时同步）。
  'playDetail.style.coverSize': 150,
  'playDetail.style.coverRadius': 16,
  'playDetail.style.miniLyricFontSize': 130,
  // 竖屏默认值（同样只是 `playDetail.profiles.v2_portrait.lrcFontSize` 的镜像）。
  // 横屏那套默认值未动，见 `core/playDetailProfile.ts` 的 createDefaultPlayDetailProfiles。
  'playDetail.vertical.style.lrcFontSize': 250,
  'playDetail.horizontal.style.lrcFontSize': 220,
  'playDetail.isShowLyricProgressSetting': true,
  // 播放页背景风格：global=跟随全局（主题里的全局背景模糊＋全局背景不透明度），
  // trueGaussianGradient=LE 式真高斯模糊加渐变。
  'playDetail.bgStyle': 'trueGaussianGradient',
  // 蒙版预设：'original'（原始观感）/ 'tint'（封面主色着色 + 压暗）/ 'blur'（加强模糊）/
  // 'tintBlur'（两者同时）。默认 original，保证升级后观感零变化。
  'playDetail.bgMaskStyle': 'original',
  // 参数调试（动态模板）：默认**开启**，预置值 = 软件默认模糊界面参数
  // （见 core/bgTune.ts 的 ORIGINAL_TUNE / cloneOriginalTune，2026-09-19 用户在设备上调定）。
  // 这一份同时是「重置」「填入默认模糊预设」的目标和缺字段兜底，
  // 所以用户开启模糊界面时永远拿到同一套观感。
  'playDetail.bgTune': cloneOriginalTune(),
  /*
    ⚠️ 这里**刻意没有** `playDetail.bgTuneRev`（哨兵键，常量见 core/bgTune.ts 的 `BG_TUNE_REV`）。

    它一旦写进默认值，`initSetting` 落盘「默认值 ∪ 存储值」时就会给**每台设备**都补一个
    当前版本号，读取侧的 `resolveBgTune()` 于是误判成「用户在当前版本下改过」，
    把存储里的旧参数原样采信 —— 版本号失效，默认值再怎么改都传不到设备上（2026-09-19 踩过）。

    所以这个键只能由两处写入：用户真改参数时（core/common.ts 的 updateSetting 盖章）、
    以及 initSetting 的迁移与 `cloneOriginalTune()` 成对写入。
  */
  // 「界面调试」：在播放详情页叠一层可拖拽的分隔线编辑器，只影响显示。
  'playDetail.bgTuneDebug': false,
  'playDetail.bgFollowGlobal': true,
  // 值域 0–100（每档 1 = 1%），换算见 PageContent 的 `picOpacity / 100`。
  // 2026-09-19：曾短暂收窄为 0–20、默认 12；同日回退到 0–100、默认 60。
  'playDetail.bgPicOpacity': 60,
  // 播放详情页背景模糊度，值域 0–20（每档 1），与全局 `theme.blur` 同域；
  // 2026-09-19 由 0–10 扩档为 20 档，默认 5 未变。直接作 `blurRadius` 消费，无换算。
  'playDetail.bgBlur': 5,
  'playDetail.profiles': createDefaultPlayDetailProfiles(),

  'desktopLyric.enable': false,
  'desktopLyric.isLock': false,
  'desktopLyric.width': 100,
  'desktopLyric.maxLineNum': 5,
  'desktopLyric.isSingleLine': false,
  'desktopLyric.showToggleAnima': true,
  // ⚠️ 桌面歌词窗口位置的单位是「屏幕宽/高的百分比(0-100)」，不是像素：
  // 原生按 `lyricViewX / 100` 还原（LyricView.java），写像素会被放大 100 倍后钳到屏幕底部。
  'desktopLyric.position.x': 0,
  'desktopLyric.position.y': 15,
  'desktopLyric.textPosition.x': 'center',
  'desktopLyric.textPosition.y': 'center',
  'desktopLyric.style.fontSize': 180,
  'desktopLyric.style.opacity': 100,
  'desktopLyric.style.lyricUnplayColor': 'rgba(255, 255, 255, 1)',
  'desktopLyric.style.lyricPlayedColor': 'rgba(7, 197, 86, 1)',
  'desktopLyric.style.lyricShadowColor': 'rgba(0, 0, 0, 0.6)',

  'search.isShowHotSearch': true,
  'search.isShowHistorySearch': true,
  'search.enabledSources': {
    kw: true,
    kg: true,
    tx: true,
    wy: true,
    mg: true,
    bilibili: true,
    git: true,
    qs: true,
    all: true,
  },

  'list.uiLayout': 'v1',
  'list.isClickPlayList': true,
  'list.isShowSource': true,
  'list.isShowAlbumName': false,
  'list.isSaveScrollLocation': true,
  'list.addMusicLocationType': 'top',
  'list.isShowMyListSubMenu': false,
  'list.isAutoSaveDailyRec': false,
  'list.isShowCover': true,
  'list.isOldMyListUI': false,

  'menu.playLater': true,
  'menu.addTo': true,
  'menu.share': true,
  'menu.playMV': true,
  'menu.songDetail': true,
  'menu.dislike': true,

  'menu.downloadOneDrive': true,
  'menu.downloadWebDav': true,
  'menu.downloadWyCloud': true,

  'menu.moveTo': true,
  'menu.changePosition': true,
  'menu.changeSource': true,
  'artistDetail.albumViewMode': 'list',

  'download.enable': true,
  'download.concurrentCount': 1,
  'download.path': '',
  'download.fileName': '歌名 - 歌手',
  'download.writeLyric': false,
  'download.writeRomaLyric': false,
  'download.writeEmbedLyric': true,
  'download.writeMetadata': true,
  'download.writePicture': true,
  'download.writeAlias': false,
  'download.quality': '128k',
  'download.qualityMode': 'global',
  'download.qualityBySource': {
    kw: '320k',
    kg: '320k',
    tx: '320k',
    wy: '320k',
    mg: '320k',
    qs: '320k',
  },

  'sync.enable': false,
  'sync.webdav.autoSync': false,
  'sync.webdav.autoSyncFrequency': 'daily',
  'sync.webdav.lastAutoSyncDay': '',
  'sync.webdav.lastAutoSyncWeek': '',
  'sync.webdav.syncLists': true,
  'sync.webdav.syncPlayStats': false,
  'sync.webdav.syncDownloadTasks': false,
  'sync.webdav.syncSettings': false,
  'sync.webdav.syncThemes': false,
  'sync.webdav.syncImages': false,
  'sync.webdav.syncCookies': false,
  'sync.webdav.syncWebAccounts': false,
  'sync.webdav.url': '',
  'sync.webdav.username': '',
  'sync.webdav.password': '',
  'sync.webdav.path': '/LX_Music/',
  'sync.webdav.uploadPath': '/LX_Music/',
  'sync.webdav.lastSyncTimeLists': 0,

  // 软件默认主题：「乌漆嘛黑」(`ming`，原名「青出于黑」)。2026-09-20 由 'mid_autumn' 改来，
  // 存量设备靠 version '2.5' 的迁移跟随（见 config/setting.ts）。
  // ⚠️ `theme.lightId` / `theme.darkId` 是全项目**无消费点**的死键（只有这里与
  //    types/app_setting.d.ts 声明，没有任何读取），真正决定当前主题的只有 `theme.id`；
  //    亮/暗由 `common.isDarkTheme` / `common.isAutoTheme` 决定（见 theme/themes/index.ts:593 getTheme）。
  'theme.id': 'ming',
  'theme.lightId': 'mid_autumn',
  'theme.darkId': 'black',
  'theme.hideBgDark': false,
  'theme.dynamicBg': true,
  'theme.dynamicBgGlobal': true,
  /*
    主题模糊渐变：把**当前主题的背景图**送进播放详情页那条「真高斯模糊 + 上下渐变蒙版」链，
    作为全局背景（首页 / 列表 / 侧栏 / 更多操作栏 / 播放列表 / 播放详情设置面板）。

    ⚠️ 与 `theme.dynamicBgGlobal` **互斥**（只能开一个）：后者用的是「当前歌曲封面」，
    前者用的是「主题背景图」，两者都是全屏背景、同时开没有意义且会互相打架。
    互斥由设置项自己保证（见 settings/Theme/IsThemeGradientBg.tsx 与 IsDynamicBgGlobal.tsx），
    不在这里做兜底 —— 默认值 false，新装设备不会撞上。
  */
  'theme.gradientBg': false,
  // 全局背景模糊，值域 0–20（每档 1）。该值直接作 `blurRadius` 消费，无归一化换算。
  // 2026-09-19 由 0–10 扩档为 20 档；默认 5 未变，所以观感与扩档前一致、无需迁移。
  'theme.blur': 5,
  'theme.fontShadow': false,
  'theme.isLandscapeStretch': false,
  'theme.customBgPicPath': '',
  // 全局背景不透明度，值域 0–100（每档 1 = 1%）。
  // 2026-09-19：曾短暂收窄为 0–20（默认 12），同日按用户要求回退到 0–100、默认 60。
  // ⚠️ 改这个上限必须同步 5 处 `值 / 100` 换算（PageContent / MusicActionSheet /
  //    PlayerPlaylist / DrawerNav / SettingPopup）。
  'theme.picOpacity': 60,
  'theme.sectionOpacity': 45,
  'theme.subContainerOpacity': 30,
  // 底层播放器（/多选操作条）背景不透明度，值域 0–100（每档 1 = 1%）。
  // 消费点一律按 `值 / 100` 换算，共 3 处：PlayerBar:208 / FloatingMultiSelectBar:93 / MultipleModeBar:111。
  // 2026-09-19 由 55 提到 95（存量设备靠 version '2.3' 的迁移跟随，见 config/setting.ts）。
  'theme.bottomPlayerBgOpacity': 95,
  'theme.bottomPlayerBgRadius': 32,
}

if (new Date().getMonth() < 2) {
  defaultSetting['theme.id'] = 'happy_new_year'
  defaultSetting['desktopLyric.style.lyricPlayedColor'] = 'rgba(255, 18, 34, 1)'
}

export default defaultSetting
