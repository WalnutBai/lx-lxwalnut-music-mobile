import type { WebDAVConflictValue } from '@/core/sync/webdavSharedState'
import { FAILURE_STRATEGY_LABELS, getPlaybackQualityLabel, langList, PLAY_MODE_LABELS, type I18n, type Message } from '@/lang'

type Translate = I18n['t']

const labels: Partial<Record<keyof LX.AppSetting, keyof Message>> = {
  'version.autoCheckUpdate': 'setting_version_auto_check_update',
  'common.isAutoTheme': 'setting_basic_theme_auto_theme',
  'common.isDarkTheme': 'setting_basic_theme_dark_theme',
  'common.langId': 'setting_basic_lang',
  'common.shareType': 'setting_basic_share_type',
  'common.drawerLayoutPosition': 'setting_basic_drawer_layout_position',
  'common.splitLeaderboard': 'setting_basic_split_leaderboard',
  'common.homePageScroll': 'setting_basic_home_page_scroll',
  'common.showSidebarFooter': 'setting_basic_sidebar_footer',
  'common.useSystemFileSelector': 'setting_basic_use_system_file_selector',
  'common.localMusic.enableDurationFilter': 'local_music_duration_filter',
  'common.localMusic.minDuration': 'local_music_min_duration',
  'common.alwaysKeepStatusbarHeight': 'setting_basic_always_keep_statusbar_height',
  'common.lockLandscape': 'setting_basic_lock_landscape',
  'common.autoLandscapeOnCar': 'setting_basic_auto_landscape_on_car',
  'common.hideNavigationBar': 'setting_other_hide_navigation_bar',
  'common.hideStatusBar': 'setting_other_hide_status_bar',
  'common.immersiveFullscreen': 'setting_other_immersive_fullscreen',
  'common.isEnableLog': 'setting_other_log_enable_all',
  'common.isEnableAccountLog': 'setting_other_log_account_log',
  'common.isEnablePlayerLog': 'setting_other_log_player_log',
  'common.isEnableSearchLog': 'setting_other_log_search_log',
  'common.isEnableSyncLog': 'setting_other_log_sync_log',
  'common.isEnableXiaoaiLog': 'setting_other_log_xiaoai_log',
  'common.isEnablePluginLog': 'setting_other_log_plugin_log',
  'common.navStatus': 'setting_basic_sidebar_display',
  'playStats.minListenSeconds': 'play_stats_config_threshold',
  'playStats.enableOnline': 'play_stats_config_mode_online',
  'playStats.enableLocal': 'play_stats_config_mode_local',
  'playStats.enableWeb': 'play_stats_config_mode_web',
  'playStats.enableXiaoai': 'play_stats_config_mode_xiaoai',
  'player.startupAutoPlay': 'setting_basic_startup_auto_play',
  'player.startupPushPlayDetailScreen': 'setting_basic_startup_push_play_detail_screen',
  'localRec.strength': 'local_home_prefs_strength',
  'localRec.dailyN': 'local_home_prefs_daily',
  'localRec.radioN': 'local_home_prefs_radio',
  'localRec.preferFav': 'local_home_prefs_fav',
  'player.playQuality': 'setting_play_quality_priority',
  'player.playQualityMode': 'setting_quality_mode_play',
  'player.playQualityBySource': 'setting_quality_platform_play',
  'player.isCoverCircular': 'setting_player_cover_circular',
  'player.floatingPlayerLeftMargin': 'setting_player_floating_left_margin',
  'player.floatingPlayerBottomMargin': 'setting_player_floating_bottom_margin',
  'player.volume': 'play_detail_setting_volume',
  'player.playbackRate': 'play_detail_setting_playback_rate',
  'player.cacheSize': 'setting_play_cache_size',
  'player.isAutoCleanPlayedList': 'setting_play_auto_clean_played_list',
  'player.isHandleAudioFocus': 'setting_play_audio_mix',
  'player.isEnableAudioPreload': 'setting_play_audio_preload',
  'player.isShowLyricTranslation': 'setting_play_show_translation',
  'player.isShowLyricRoma': 'setting_play_show_roma',
  'player.isLyricBold': 'setting_play_lyric_bold',
  'player.isS2t': 'setting_play_s2t',
  'player.isShowBluetoothLyric': 'setting_play_show_bluetooth_lyric',
  'player.isEnableWordByWordLyric': 'setting_basic_word_by_word_lyric',
  'player.isOldPlayerStyle': 'setting_basic_restore_old_player_style',
  'player.isFixedBottomPlayer': 'setting_player_fixed_bottom_player',
  'player.enableAutoToggleSource': 'setting_play_enable_auto_toggle_source',
  'player.toggleSourceMaxRetry': 'setting_play_toggle_source_max_retry',
  'player.enableFailureStrategy': 'setting_play_failure_enable',
  'player.mainProcessTimeout': 'setting_play_main_process_timeout',
  'player.failureStrategy': 'setting_play_failure_strategy',
  'player.enableCacheValidation': 'setting_play_cache_validation',
  'player.isEnableSoundSetting': 'setting_sound',
  'player.isEnableAudioFxLog': 'setting_play_audiofx_log',
  'player.liquidGlassEnabled': 'setting_play_liquid_glass_enable',
  'player.liquidGlassOpacity': 'setting_play_liquid_glass_opacity',
  'player.liquidGlassShadow': 'setting_play_liquid_glass_shadow',
  'player.liquidGlassStyle': 'setting_play_liquid_glass_style',
  'player.liquidGlassEffect': 'setting_play_liquid_glass_effect',
  'player.liquidGlassTintOpacity': 'setting_play_liquid_glass_tint_opacity',
  'playDetail.isKeepAwake': 'setting_basic_play_detail_keep_awake',
  'playDetail.isCoverSpin': 'play_detail_setting_cover_spin',
  'playDetail.isShowPlayerOnLyric': 'play_detail_setting_show_player_on_lyric',
  'playDetail.isShowSource': 'play_detail_setting_show_source',
  'playDetail.isShowQuality': 'play_detail_setting_show_quality',
  'playDetail.style.newUI': 'play_detail_setting_style',
  'playDetail.style.align': 'play_detail_setting_lrc_align',
  'playDetail.style.miniLyricAlign': 'play_detail_setting_mini_lrc_align',
  'playDetail.style.coverSize': 'play_detail_setting_cover_size',
  'playDetail.style.coverRadius': 'play_detail_setting_cover_radius',
  'playDetail.style.miniLyricFontSize': 'play_detail_setting_mini_lyric_font_size',
  'playDetail.isShowLyricProgressSetting': 'play_detail_setting_show_lyric_progress_setting',
  'playDetail.bgTune': 'play_detail_setting_bg_tune',
  'desktopLyric.enable': 'setting_lyric_desktop_enable',
  'desktopLyric.isLock': 'setting_lyric_desktop_lock',
  'desktopLyric.width': 'setting_lyric_desktop_view_width',
  'desktopLyric.maxLineNum': 'setting_lyric_desktop_maxlineNum',
  'desktopLyric.isSingleLine': 'setting_lyric_desktop_single_line',
  'desktopLyric.showToggleAnima': 'setting_lyric_desktop_toggle_anima',
  'desktopLyric.textPosition.x': 'setting_lyric_desktop_text_x',
  'desktopLyric.textPosition.y': 'setting_lyric_desktop_text_y',
  'desktopLyric.style.fontSize': 'setting_lyric_desktop_text_size',
  'desktopLyric.style.opacity': 'setting_lyric_desktop_text_opacity',
  'search.isShowHotSearch': 'setting_search_show_hot_search',
  'search.isShowHistorySearch': 'setting_search_show_history_search',
  'list.isClickPlaylistAdd': 'setting_list_click_action_playlist',
  'list.isClickLeaderboardAdd': 'setting_list_click_action_leaderboard',
  'list.isClickSearchAdd': 'setting_list_click_action_search',
  'list.addMusicLocationType': 'setting_list_add_music_location_type',
  'menu.playLater': 'play_later',
  'menu.dislike': 'dislike',
  'menu.share': 'copy_name',
  'download.concurrentCount': 'setting_download_concurrent_count',
  'download.fileName': 'setting_download_filename_label',
  'download.writeLyric': 'setting_download_write_lyric',
  'download.writeRomaLyric': 'setting_download_write_roma_lyric',
  'download.writeEmbedLyric': 'setting_download_write_embed_lyric',
  'download.writeMetadata': 'setting_download_write_metadata',
  'download.writePicture': 'setting_download_write_picture',
  'download.writeAlias': 'setting_download_write_alias',
  'download.qualityMode': 'setting_quality_mode_download',
  'theme.id': 'setting_basic_theme',
  'theme.dynamicBg': 'setting_basic_theme_dynamic_bg',
  'theme.dynamicBgGlobal': 'setting_basic_theme_dynamic_bg_global',
  'theme.blur': 'setting_basic_theme_gradient_bg',
  'theme.fontShadow': 'setting_basic_theme_font_shadow',
  'theme.isLandscapeStretch': 'setting_basic_theme_landscape_stretch',
  'theme.customBgPicPath': 'theme_edit_modal__bg_image',
  'theme.bottomPlayerBgOpacity': 'setting_basic_theme_bottom_player_bg_opacity',
  'theme.bottomPlayerBgRadius': 'setting_basic_theme_bottom_player_bg_radius',
  'theme.searchTipOpacity': 'setting_basic_theme_search_tip_opacity',
  'common.homeFeedSource': 'setting_sync_label_common_homefeedsource',
  'common.myPageSource': 'setting_sync_label_common_mypagesource',
  'player.togglePlayMethod': 'setting_sync_label_player_toggleplaymethod',
  'theme.lightId': 'setting_sync_label_theme_lightid',
  'theme.darkId': 'setting_sync_label_theme_darkid',
  'theme.hideBgDark': 'setting_sync_label_theme_hidebgdark',
  'theme.picOpacity': 'setting_sync_label_theme_picopacity',
  'common.isAgreePact': 'setting_sync_label_common_isagreepact',
  'common.autoHidePlayBar': 'setting_sync_label_common_autohideplaybar',
  'common.isCarMode': 'setting_sync_label_common_iscarmode',
  'common.showBackBtn': 'setting_sync_label_common_showbackbtn',
  'common.showExitBtn': 'setting_sync_label_common_showexitbtn',
  'common.localMusic.useMediaStore': 'setting_sync_label_common_localmusic_usemediastore',
  'common.localMusic.blockEnabled': 'local_music_exclude_folders',
  'common.xiaoai_enabled': 'nav_xiaoai',
  'common.xiaoai_cast': 'setting_sync_label_common_xiaoai_cast',
  'common.xiaomusic_card_bg_opacity': 'setting_sync_label_common_xiaomusic_card_bg_opacity',
  'debug.showRelaySetting': 'setting_sync_label_debug_showrelaysetting',
  'debug.showCkRefresh': 'setting_sync_label_debug_showckrefresh',
  'debug.showLiquidGlass': 'setting_sync_label_debug_showliquidglass',
  'common.navOrder': 'setting_sync_label_common_navorder',
  'common.sectionExpandedStatus': 'setting_sync_label_common_sectionexpandedstatus',
  'localRec.artistWeights': 'setting_sync_label_localrec_artistweights',
  'localRec.statsOpen': 'setting_sync_label_localrec_statsopen',
  'localRec.statsRange': 'setting_sync_label_localrec_statsrange',
  'localRec.pageLayout': 'setting_sync_label_localrec_pagelayout',
  'player.relayEnabled': 'setting_sync_label_player_relayenabled',
  'player.relayBySource': 'setting_sync_label_player_relaybysource',
  'player.timeoutExit': 'timeout_exit_title',
  'player.timeoutExitPlayed': 'setting_sync_label_player_timeoutexitplayed',
  'player.isShowNotificationImage': 'setting_sync_label_player_isshownotificationimage',
  'player.debugCacheMode': 'setting_sync_label_player_debugcachemode',
  'player.debugInjectFakeUrl': 'setting_sync_label_player_debuginjectfakeurl',
  'playDetail.isShowAlbumName': 'setting_sync_label_playdetail_isshowalbumname',
  'playDetail.vertical.style.lrcFontSize': 'setting_sync_label_playdetail_vertical_style_lrcfontsize',
  'playDetail.horizontal.style.lrcFontSize': 'setting_sync_label_playdetail_horizontal_style_lrcfontsize',
  'playDetail.bgDynamic': 'setting_sync_label_playdetail_bgdynamic',
  'playDetail.bgMaskStyle': 'setting_sync_label_playdetail_bgmaskstyle',
  'playDetail.profiles': 'setting_sync_label_playdetail_profiles',
  'desktopLyric.position.x': 'setting_sync_label_desktoplyric_position_x',
  'desktopLyric.position.y': 'setting_sync_label_desktoplyric_position_y',
  'desktopLyric.style.lyricUnplayColor': 'setting_sync_label_desktoplyric_style_lyricunplaycolor',
  'desktopLyric.style.lyricPlayedColor': 'setting_sync_label_desktoplyric_style_lyricplayedcolor',
  'desktopLyric.style.lyricShadowColor': 'setting_sync_label_desktoplyric_style_lyricshadowcolor',
  'online.platformVisibility': 'setting_sync_label_online_platformvisibility',
  'list.isShowSource': 'setting_sync_label_list_isshowsource',
  'list.isShowAlbumName': 'setting_sync_label_list_isshowalbumname',
  'list.isSaveScrollLocation': 'setting_sync_label_list_issavescrolllocation',
  'list.isShowCover': 'setting_sync_label_list_isshowcover',
  'menu.addTo': 'selection_add_to_sheet',
  'menu.playMV': 'play_mv',
  'menu.songDetail': 'track_detail',
  'menu.downloadOneDrive': 'setting_sync_label_menu_downloadonedrive',
  'menu.downloadWebDav': 'setting_sync_label_menu_downloadwebdav',
  'menu.downloadWyCloud': 'setting_sync_label_menu_downloadwycloud',
  'menu.moveTo': 'setting_sync_label_menu_moveto',
  'menu.changePosition': 'change_position',
  'menu.changeSource': 'setting_sync_label_menu_changesource',
  'artistDetail.albumViewMode': 'setting_sync_label_artistdetail_albumviewmode',
  'download.enable': 'setting_sync_label_download_enable',
  'download.quality': 'setting_sync_label_download_quality',
  'download.qualityBySource': 'setting_sync_label_download_qualitybysource',
  'my_page.localUserName': 'setting_sync_label_my_page_localusername',
}

const platformKeys: Record<string, keyof Message> = {
  tx: 'source_real_tx', wy: 'source_real_wy', kg: 'source_real_kg',
  kw: 'source_real_kw', mg: 'source_real_mg', qs: 'source_real_qs',
  local: 'setting_sync_webdav_conflict_local',
}
const aligned = (prefix: string, values = ['left', 'center', 'right']) => Object.fromEntries(values.map(value => [value, prefix + value]))
const options: Record<string, Record<string, string>> = {
  'common.drawerLayoutPosition': { left: 'setting_basic_drawer_layout_position_left', right: 'setting_basic_drawer_layout_position_right' },
  'common.shareType': { system: 'setting_basic_share_type_system', clipboard: 'setting_basic_share_type_clipboard' },
  'common.homeFeedSource': platformKeys,
  'common.myPageSource': platformKeys,
  'player.togglePlayMethod': PLAY_MODE_LABELS,
  'player.playQualityMode': { global: 'setting_sync_webdav_mode_global', platform: 'setting_sync_webdav_mode_platform' },
  'download.qualityMode': { global: 'setting_sync_webdav_mode_global', platform: 'setting_sync_webdav_mode_platform' },
  'download.fileName': { '歌名 - 歌手': 'setting_download_filename_format_1', '歌手 - 歌名': 'setting_download_filename_format_2', '歌名': 'setting_download_filename_format_3' },
  'player.liquidGlassStyle': { halcyon: 'setting_play_liquid_glass_style_halcyon', soft: 'setting_play_liquid_glass_style_soft', flat: 'setting_play_liquid_glass_style_flat' },
  'playDetail.style.newUI': { v1: 'play_detail_setting_style_v1', v2: 'play_detail_setting_style_v2', v3: 'play_detail_setting_style_v3' },
  'playDetail.style.align': aligned('play_detail_setting_lrc_align_'),
  'playDetail.style.miniLyricAlign': aligned('play_detail_setting_mini_lrc_align_'),
  'desktopLyric.textPosition.x': aligned('setting_lyric_desktop_text_x_'),
  'desktopLyric.textPosition.y': aligned('setting_lyric_desktop_text_y_', ['top', 'center', 'bottom']),
  'list.addMusicLocationType': { top: 'setting_list_add_music_location_type_top', bottom: 'setting_list_add_music_location_type_bottom' },
  'artistDetail.albumViewMode': { list: 'local_music_view_list', grid: 'local_music_view_grid' },
}
const settingLabel = (key: string, t: Translate) => {
  const label = Object.prototype.hasOwnProperty.call(labels, key) && labels[key as keyof LX.AppSetting]
  return label ? t(label) : key
}
const optionLabel = (value: string, keys: Record<string, string>, t: Translate) => {
  const message = Object.prototype.hasOwnProperty.call(keys, value) && keys[value]
  return message ? t(message as keyof Message) || value : value
}
const switchLabel = (value: boolean, t: Translate) =>
  t(value ? 'setting_sync_webdav_value_enabled' : 'setting_sync_webdav_value_disabled')

export const formatSettingValue = (key: string, value: string, t: Translate, themeNames: Readonly<Record<string, string>> = {}) => {
  if (value === '未设置') return t('setting_sync_webdav_value_unset')
  // These fields contain user-entered text, not boolean/JSON values.
  if (key === 'my_page.localUserName') return value
  if (key === 'common.langId') return (value === 'null' ? langList[0]?.name : langList.find(({ locale }) => locale === value)?.name) ?? value
  if (key === 'theme.id' || key === 'theme.lightId' || key === 'theme.darkId') return Object.prototype.hasOwnProperty.call(themeNames, value) ? themeNames[value] : value
  if (Object.prototype.hasOwnProperty.call(options, key)) return optionLabel(value, options[key], t)
  if (value === 'true' || value === 'false') return switchLabel(value === 'true', t)
  if (key === 'player.playQuality' || key === 'download.quality') return getPlaybackQualityLabel(value)
  if (key === 'player.cacheSize' && value === '0') return t('setting_play_cache_size_no_cache')
  if (key === 'player.failureStrategy' || key === 'common.navOrder' || key === 'common.navStatus' ||
      key === 'online.platformVisibility' || key === 'player.playQualityBySource' || key === 'download.qualityBySource' || key === 'player.relayBySource') {
    try {
      const data: unknown = JSON.parse(value)
      if (Array.isArray(data)) {
        const items = key === 'player.failureStrategy' ? FAILURE_STRATEGY_LABELS : Object.fromEntries(data.map(id => [id, id]))
        return data.map(id => optionLabel(String(id), items, t)).join(' · ')
      }
      if (data && typeof data === 'object') return Object.entries(data).map(([id, item]) => {
        const name = key === 'common.navStatus' ? optionLabel(id, { [id]: id }, t) : optionLabel(id, platformKeys, t)
        const label = typeof item === 'boolean' ? switchLabel(item, t)
          : key === 'player.relayBySource' ? optionLabel(String(item), platformKeys, t) : getPlaybackQualityLabel(String(item))
        return name + '：' + label
      }).join(' · ')
    } catch { /* Keep unknown historical values readable. */ }
  }
  return value
}

const groupLabels: Record<string, keyof Message> = {
  settings: 'setting_sync_webdav_system_settings',
  playlists: 'setting_backup_option_lists',
  lists: 'setting_backup_option_lists',
  userApis: 'setting_sync_webdav_custom_sources',
  themes: 'setting_backup_option_themes',
  images: 'setting_backup_option_images',
}
export const groupTitle = (key: string, title: string, t: Translate) => {
  if (key.startsWith('cookies:')) return t('setting_backup_option_cookies') + ' · ' + optionLabel(key.slice(8), platformKeys, t)
  return Object.prototype.hasOwnProperty.call(groupLabels, key) ? t(groupLabels[key]) : title
}
export const rowTitle = (key: string, id: string, title: string, t: Translate) => {
  if (id === 'lists:initial:default') return t('list_name_default')
  if (id === 'lists:initial:love') return t('list_name_love')
  if (id === 'lists:initial:order') return t('setting_sync_webdav_playlist_order')
  if (id.startsWith('settings:')) return settingLabel(id.slice(9), t)
  if (id === 'themes:darkMode') return t('setting_sync_webdav_dark_mode')
  if (id === 'themes:pack') return t('setting_sync_webdav_theme_pack')
  if (id.startsWith('themes:')) return settingLabel(id.slice(7), t)
  if (id === key) return ''
  if (key === 'userApis') return title === '自定义音源顺序'
    ? t('setting_sync_webdav_source_order') : title.replace(/^自定义音源 · /, '')
  return title
}

const firstDifferentExample = (items: string[], other: string[]) => {
  const index = items.findIndex((item, i) => item !== other[i])
  return index < 0 ? items[0] : items[index]
}

export const formatConflictValue = (id: string, value: WebDAVConflictValue, t: Translate, themeNames: Readonly<Record<string, string>> = {}, other: WebDAVConflictValue = '') => {
  if (typeof value === 'string') {
    if (id === 'themes:darkMode') return optionLabel(value, {
      system: 'setting_sync_webdav_mode_system',
      dark: 'setting_sync_webdav_mode_dark',
      light: 'setting_sync_webdav_mode_light',
    }, t)
    if (id === 'themes:theme.bottomPlayerBgOpacity' || id === 'themes:theme.searchTipOpacity') return value + '%'
    if (id.startsWith('themes:') && id !== 'themes:pack') return formatSettingValue(id.slice(7), value, t, themeNames)
    return id.startsWith('settings:') ? formatSettingValue(id.slice(9), value, t, themeNames) : value
  }
  if (value.kind === 'playlists') return [
    t('list_name_default') + '：' + t('my_page_count_tracks', { num: value.defaultCount }),
    t('list_name_love') + '：' + t('my_page_count_tracks', { num: value.loveCount }),
    t('my_page_tab_created') + '：' + t('my_page_count_lists', { num: value.userListCount }) + ' / ' + t('my_page_count_tracks', { num: value.userTrackCount }),
  ].join('\n')
  const example = firstDifferentExample(value.examples, typeof other === 'string' || other.kind === 'playlists' ? [] : other.examples)
  if (value.kind === 'sources') {
    return [t('setting_sync_webdav_value_sources', { count: value.count }), example].filter(Boolean).join(' · ')
  }
  const { resourceCount, themeCount, fields } = value
  const rank = (key: string) => ['theme.id', 'theme.lightId', 'theme.darkId'].indexOf(key)
  const visible = fields.filter(({ key }) => Object.prototype.hasOwnProperty.call(labels, key))
    .sort((a, b) => (rank(a.key) < 0 ? 3 : rank(a.key)) - (rank(b.key) < 0 ? 3 : rank(b.key)) || a.key.localeCompare(b.key))
    .slice(0, 2)
  return [
    t('setting_sync_webdav_value_resources', { count: resourceCount }),
    ...(themeCount === undefined ? [] : [t('setting_sync_webdav_value_themes', { count: themeCount })]),
    ...(fields.length ? [t('setting_sync_webdav_setting_differences', { count: fields.length })] : []),
    ...visible.map(({ key, value }) => settingLabel(key, t) + '：' + formatSettingValue(key, value, t, themeNames)),
    ...(example ? [example] : []),
  ].join(' · ')
}
