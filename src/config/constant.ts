export const PLAYER_BAR_SAFE_HEIGHT = 96
export const HEADER_HEIGHT = 42
export const LIST_ITEM_HEIGHT = 70
export const LIST_SCROLL_POSITION_KEY = '__LIST_SCROLL_POSITION_KEY__'
// 各平台在线歌单列表的滚动位置 key（互不共享）
export const SONG_LIST_SCROLL_POSITION_KEY = '__SONG_LIST_SCROLL_POSITION_KEY__'
export const TX_PLAYLIST_SCROLL_POSITION_KEY = '__TX_PLAYLIST_SCROLL_POSITION_KEY__'
export const KG_PLAYLIST_SCROLL_POSITION_KEY = '__KG_PLAYLIST_SCROLL_POSITION_KEY__'
// 搜索界面（歌单搜索结果）的滚动位置 key：与歌单界面共用 Songlist 组件，必须独立记忆
export const SEARCH_SONGLIST_SCROLL_POSITION_KEY = '__SEARCH_SONGLIST_SCROLL_POSITION_KEY__'

export const SPLIT_CHAR = {
  DISLIKE_NAME: '@',
  DISLIKE_NAME_ALIAS: '#',
} as const

export const LIST_IDS = {
  DEFAULT: 'default',
  LOVE: 'love',
  TEMP: 'temp',
  DOWNLOAD: 'download',
  PLAY_LATER: null,
} as const

export enum COMPONENT_IDS {
  home = 'home',
  playDetail = 'playDetail',
  visualizer = 'visualizer',
  songlistDetail = 'songlistDetail',
  comment = 'comment',
  ARTIST_DETAIL = 'ARTIST_DETAIL',
  ALBUM_DETAIL_SCREEN = 'ALBUM_DETAIL_SCREEN',
  DOWNLOAD_MANAGER = 'DOWNLOAD_MANAGER',
  SIMILAR_SONGS_SCREEN = 'SIMILAR_SONGS_SCREEN',
  THEME_EDITOR = 'THEME_EDITOR',
  DEBUG_PANEL = 'DEBUG_PANEL',
  PLAY_STATS = 'PLAY_STATS',
}

export enum NAV_SHEAR_NATIVE_IDS {
  playDetail_pic = 'playDetail_pic',
  playDetail_header = 'playDetail_header',
  playDetail_player = 'playDetail_player',
  songlistDetail_pic = 'songlistDetail_pic',
  songlistDetail_title = 'songlistDetail_title',
}

export const storageDataPrefix = {
  setting: '@setting_v1',
  userList: '@user_list',
  viewPrevState: '@view_prev_state',

  list: '@list__',
  listScrollPosition: '@list_scroll_position',
  listPrevSelectId: '@list_prev_select_id',
  playHistory: '@play_history',
  playStats: '@play_stats',

  lyric: '@lyric__',
  musicUrl: '@music_url__',
  musicOtherSource: '@music_other_source__',
  playInfo: '@play_info',

  sync: '@sync_',
  syncAuthKey: '@sync_auth_key',
  syncHost: '@sync_host',
  syncHostHistory: '@sync_host_history',

  openStoragePath: '@open_storage_path',
  selectedManagedFolder: '@selected_managed_folder',
  notificationTipEnable: '@notification_tip_enable',
  ignoringBatteryOptimizationTipEnable: '@ignoring_battery_optimization_tip_enable',

  searchHistoryList: '@search_history_list',
  listUpdateInfo: '@list_update_info',
  ignoreVersion: '@ignore_version',
  ignoreVersionFailTipTimeKey: '@ignore_version_fail_tip_time',
  leaderboardSetting: '@leaderboard_setting',
  songListSetting: '@songist_setting',
  searchSetting: '@search_setting',
  /**
   * ⚠️ 遗留键，**已无任何读取方**（2026-10-30 搜索域把按日轮转整条链路删掉、改成 400 池 → 随机 18，
   * 见 `core/hotSearch.ts` 的 `loadPool` / `shufflePick`）。旧数据由 `config/setting.ts` 的
   * `initSetting` 末尾一次性清除，避免死数据长期滞留在老设备的 AsyncStorage 里。
   * （更正一句容易想错的话：它**不会**跟着备份上传——`getAllDataForSync` 早已不收集存储快照。）
   * **不要复用它**，新的池快照键是下面的 `hotSearchPool`。
   */
  hotSearchRotation: '@hot_search_rotation',
  /*
    下游 UI 同步（2026-10-30）新增的快照键。全部按「首帧先读盘、再联网刷新」用，
    与下游 `OnlineSearchSnapshotStore.kt` / `OnlineBoardsSnapshotStore.kt` 同思路。

    ⚠️ 后缀约定：按平台分片的键用 `__` 结尾再接 source（参照 `list: '@list__'`、`lyric: '@lyric__'`），
    拼接后例如 `@boards_covers__wy`。不要写成 `@boards_covers_<source>` 这类混合分隔符。
    ⚠️ 这些都还没被读写过（第二段才会接），加在这里是先把**键空间**定死，免得各域自己发明字符串。
  */
  /** 热搜池快照（≤400 词，见 `core/hotSearch.ts` 的 `ALL_POOL_LIMIT`）；`@hot_search_rotation` 待退役 */
  hotSearchPool: '@hot_search_pool',
  /** 榜单封面缓存，按平台分片 */
  boardCovers: '@boards_covers__',
  /** 歌单广场状态（分类/排序/分页），按平台分片 */
  plazaState: '@plaza_state__',

  lastSelectQuality: '@last_select_quality',

  fontSize: '@font_size',

  theme: '@theme',

  cheatTip: '@cheat_tip',
  remoteLyricTip: '@remote_lyric_tip',

  dislikeList: '@dislike_list',
  playlistType: '@playlist_type',

  userApi: '@user_api__',
  downloadList: '@download_list',
  wyUidCache: '@wy_uid_cache__',
  similarSongsCache: '@similar_songs_cache',
  localAnnouncementId: '@local_announcement_id',
} as const

export const storageDataPrefixOld = {
  setting: '@setting',
  list: '@list__',
  listPosition: '@listposition__',
  listSort: '@listsort__',
  playInfo: '@play_info',
  syncAuthKey: '@sync_auth_key',
  syncHost: '@sync_host',
  syncHostHistory: '@sync_host_history',
  notificationTipEnable: '@notification_tip_enable',
} as const

export const APP_PROVIDER_NAME = 'com.lxwalnut.music.mobile.provider'

export const NAV_MENUS = [
  { id: 'nav_search', icon: 'search-2' },
  { id: 'nav_love', icon: 'love' },
  { id: 'nav_my_playlist', icon: 'svg:online-playlist' },
  { id: 'nav_kg_playlist', icon: 'album' },
  { id: 'nav_tx_playlist', icon: 'album' },
  { id: 'nav_songlist', icon: 'album' },
  { id: 'nav_top', icon: 'leaderboard' },
  { id: 'nav_xiaoai', icon: 'svg:speaker' },
  { id: 'nav_local_music', icon: 'svg:local-music' },
  { id: 'nav_webdav', icon: 'svg:onedrive' },
  { id: 'nav_onedrive', icon: 'svg:onedrive' },
  { id: 'nav_play_history', icon: 'music_time' },
  { id: 'nav_setting', icon: 'setting' },
] as const

export type NAV_ID_Type = (typeof NAV_MENUS)[number]['id']
export const SIDEBAR_NAV_IDS = [
  'nav_search',
  'nav_love',
  'nav_my_playlist',
  'nav_xiaoai',
  'nav_local_music',
  'nav_songlist',
  'nav_top',
  'nav_onedrive',
  'nav_setting',
] as const satisfies readonly NAV_ID_Type[]

export const LXM_FILE_EXT_RXP = ['json', 'lxmc', 'bin']
export const USER_API_SOURCE_FILE_EXT_RXP = ['js']

export const MUSIC_TOGGLE_MODE = {
  listLoop: 'listLoop',
  random: 'random',
  list: 'list',
  singleLoop: 'singleLoop',
  heartbeat: 'heartbeat',
  none: 'none',
} as const

export const MUSIC_TOGGLE_MODE_LIST = [
  MUSIC_TOGGLE_MODE.listLoop,
  MUSIC_TOGGLE_MODE.random,
  MUSIC_TOGGLE_MODE.list,
  MUSIC_TOGGLE_MODE.singleLoop,
  MUSIC_TOGGLE_MODE.none,
] as const

/**
 * 在线平台标签的品牌底色（歌单/专辑详情页头部左上角那个「来源平台」小按钮用，配白字）。
 *
 * ⚠️ 必须是**实色**：标签是按钮样式（实底 + 白字），白字落在浅色/半透明底上会糊成一团。
 * ⚠️ 覆盖全部 7 个在线平台，键与 `lang` 的 `source_real_*`、`ListInfoItem.source` 一致。
 * 网易（红）/ QQ（黄）/ 酷我（绿）/ 酷狗（蓝）/ 咪咕（粉）取各自品牌色；
 * 哔哩哔哩用它的标志粉，汽水音乐用带气泡感的青绿。
 * ⚠️ 这里只管观感，**不参与任何业务判断** —— 判断平台一律用 `source` 字段本身。
 */
export const SOURCE_BRAND_COLORS: Record<string, string> = {
  kw: '#14B85C',
  kg: '#2E7BF6',
  tx: '#F0A800',
  wy: '#C20C0C',
  mg: '#FF4D8D',
  qs: '#00C2B8',
  bilibili: '#FB7299',
}

export const DEFAULT_SETTING = {
  leaderboard: {
    source: 'kw' as LX.OnlineSource,
    boardId: 'kw__16',
  },

  songList: {
    source: 'kw' as LX.OnlineSource,
    sortId: 'new',
    tagName: '',
    tagId: '',
  },

  search: {
    temp_source: 'wy' as LX.OnlineSource,
    source: 'wy' as LX.OnlineSource | 'wy',
    type: 'music' as 'music' | 'songlist' | 'singer' | 'album' | 'mv',
  },

  viewPrevState: {
    id: 'nav_search' as NAV_ID_Type,
  },
}
