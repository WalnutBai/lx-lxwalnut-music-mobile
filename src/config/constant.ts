export const HEADER_HEIGHT = 42
export const LIST_ITEM_HEIGHT = 70
export const LIST_SCROLL_POSITION_KEY = '__LIST_SCROLL_POSITION_KEY__'
// 各平台在线歌单列表的滚动位置 key（互不共享）
export const SONG_LIST_SCROLL_POSITION_KEY = '__SONG_LIST_SCROLL_POSITION_KEY__'
export const TX_PLAYLIST_SCROLL_POSITION_KEY = '__TX_PLAYLIST_SCROLL_POSITION_KEY__'
export const KG_PLAYLIST_SCROLL_POSITION_KEY = '__KG_PLAYLIST_SCROLL_POSITION_KEY__'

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
  { id: 'nav_my_playlist', icon: 'album' },
  { id: 'nav_daily_rec', icon: 'svg:calendar' },
  { id: 'nav_kg_playlist', icon: 'album' },
  { id: 'nav_kg_daily_rec', icon: 'svg:calendar' },
  { id: 'nav_tx_playlist', icon: 'album' },
  { id: 'nav_tx_daily_rec', icon: 'svg:calendar' },
  { id: 'nav_songlist', icon: 'album' },
  { id: 'nav_top', icon: 'leaderboard' },
  { id: 'nav_xiaoai', icon: 'svg:speaker' },
  { id: 'nav_local_music', icon: 'album' },
  { id: 'nav_followed_artists', icon: 'svg:artist' },
  { id: 'nav_subscribed_albums', icon: 'svg:album-disc' },
  { id: 'nav_webdav', icon: 'svg:onedrive' },
  { id: 'nav_onedrive', icon: 'svg:onedrive' },
  { id: 'nav_play_history', icon: 'music_time' },
  { id: 'nav_setting', icon: 'setting' },
] as const

export type NAV_ID_Type = (typeof NAV_MENUS)[number]['id']

export interface NavGroup {
  id: string
  label: string
  icon: string
  children: NAV_ID_Type[]
}

export const NAV_GROUPS: NavGroup[] = [
  { id: 'group_online', label: 'group_online', icon: 'album', children: ['nav_tx_playlist', 'nav_my_playlist', 'nav_kg_playlist', 'nav_followed_artists', 'nav_subscribed_albums'] },
  { id: 'group_daily', label: 'group_daily', icon: 'svg:calendar', children: ['nav_tx_daily_rec', 'nav_daily_rec', 'nav_kg_daily_rec'] },
  { id: 'group_cloud', label: 'group_cloud', icon: 'svg:onedrive', children: ['nav_webdav', 'nav_onedrive'] },
]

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
    type: 'music' as 'music' | 'songlist' | 'singer' | 'album',
  },

  viewPrevState: {
    id: 'nav_search' as NAV_ID_Type,
  },
}
