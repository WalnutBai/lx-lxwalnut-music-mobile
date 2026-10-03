import { setNavActiveId } from '@/core/common'
import Event from './Event'
import commonState from '@/store/common/state'
import { type Source as SonglistSource } from '@/store/songlist/state'
import { type SearchType } from '@/store/search/state'
import DownloadTask = LX.Download.DownloadTask
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import userState from '@/store/user/state'
import { COMPONENT_IDS, LIST_IDS, type NAV_ID_Type } from '@/config/constant'
import { navigations } from '@/navigation'
import { getDailyRecCache } from '@/utils/data.ts'
import { toast } from '@/utils/tools.ts'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { isLocalMusicInfo } from '@/screens/Home/Views/LocalMusic/utils'
import { setJumpIntent, type JumpIntent } from '@/core/jumpIntent'

/**
 * QQ 推荐区 listId 后缀白名单（`tx_daily_rec_<section>`）。
 * 具体映射到 `TxPlaylist` 的哪个 Page 由该页面自己决定。
 */
const TX_REC_SECTIONS: string[] = ['daily', 'guess', 'home', 'radar', 'songlist', 'newsong']

/** 用户列表的固定 id（`allList` 里不含 DOWNLOAD，这里补齐） */
const USER_LIST_IDS: string[] = [
  LIST_IDS.DEFAULT,
  LIST_IDS.LOVE,
  LIST_IDS.TEMP,
  LIST_IDS.DOWNLOAD,
]

/**
 * 把播放中的 `listId` 归一化成「要跳到哪个平台的哪张子列表」。
 *
 * 返回 `null` 表示无法识别（调用方会提示「无法定位」而不是乱跳「我的列表」）。
 * 这里只负责分类，具体切到哪个子页由平台页自己决定（各平台 Page 命名不同）。
 */
const resolveJumpTarget = (
  listId: string
): { intent: JumpIntent; navId: NAV_ID_Type } | null => {
  // 搜索：播放时 listId 形如 `search__<source>__<关键词>`
  if (listId === 'search' || listId.startsWith('search__')) {
    return { intent: { source: '', kind: 'search' }, navId: 'nav_search' }
  }
  // 播放历史
  if (listId === 'play_history') {
    return { intent: { source: '', kind: 'playHistory' }, navId: 'nav_play_history' }
  }
  // 我的列表：默认列表 / 我喜欢 / 试听列表 / 下载列表 / 用户自建列表
  if (
    USER_LIST_IDS.includes(listId) ||
    listState.allList.some((item) => item.id === listId)
  ) {
    return { intent: { source: '', kind: 'userList' }, navId: 'nav_love' }
  }
  // 网易：每日推荐 / 私人 FM / 云盘
  if (listId === 'dailyrec_wy') {
    return {
      intent: { source: 'wy', kind: 'dailyRec', section: 'daily' },
      navId: 'nav_my_playlist',
    }
  }
  if (listId === 'wy_personal_fm') {
    return { intent: { source: 'wy', kind: 'personalFm', section: 'fm' }, navId: 'nav_my_playlist' }
  }
  if (listId === 'wy_cloud') {
    return { intent: { source: 'wy', kind: 'cloud', section: 'cloud' }, navId: 'nav_my_playlist' }
  }
  // QQ 平台内单曲：tx_daily_rec_<section>
  if (listId.startsWith('tx_daily_rec_')) {
    const section = listId.replace('tx_daily_rec_', '')
    if (!TX_REC_SECTIONS.includes(section)) return null
    return {
      intent: { source: 'tx', kind: 'dailyRec', section },
      navId: 'nav_tx_playlist',
    }
  }
  // 酷狗平台内单曲：kg_daily_rec_<type> / kg_topcard_<cardId>
  if (listId.startsWith('kg_daily_rec_')) {
    const type = listId.replace('kg_daily_rec_', '')
    if (type !== 'recommend' && type !== 'everyday') return null
    return { intent: { source: 'kg', kind: 'dailyRec', section: type }, navId: 'nav_kg_playlist' }
  }
  if (listId.startsWith('kg_topcard_')) {
    const cardId = listId.replace('kg_topcard_', '')
    if (!cardId) return null
    return {
      intent: { source: 'kg', kind: 'topCard', id: cardId, section: 'topCard' },
      navId: 'nav_kg_playlist',
    }
  }
  // 在线歌单详情：<source>__<id>
  if (listId.includes('__')) {
    const [source, sourceId] = listId.split('__')
    if (!sourceId) return null
    if (source === 'tx') {
      return { intent: { source: 'tx', kind: 'songlist', id: sourceId }, navId: 'nav_tx_playlist' }
    }
    if (source === 'kg') {
      return { intent: { source: 'kg', kind: 'songlist', id: sourceId }, navId: 'nav_kg_playlist' }
    }
    if (source === 'wy') {
      const isSubscribed = userState.wy_subscribed_playlists.some(
        (p) => String(p.id) === sourceId
      )
      // 已订阅 → 去网易云空间的歌单列表；
      // 未订阅 → 去歌单广场（`SongList/Content.tsx` 里已实现「打开这张歌单并滚到目标歌曲」）
      return {
        intent: { source: 'wy', kind: 'songlist', id: sourceId },
        navId: isSubscribed ? 'nav_my_playlist' : 'nav_songlist',
      }
    }
    return null
  }
  return null
}

// {
//   // sync: {
//   //   send_action_list: 'send_action_list',
//   //   handle_action_list: 'handle_action_list',
//   //   send_sync_list: 'send_sync_list',
//   //   handle_sync_list: 'handle_sync_list',
//   // },
// }

export class AppEvent extends Event {
  // configUpdate() {
  //   this.emit('configUpdate')
  // }

  focus() {
    this.emit('focus')
  }

  /**
   * My list updated
   */
  mylistUpdated(
    lists: Array<LX.List.MyDefaultListInfo | LX.List.MyLoveListInfo | LX.List.UserListInfo>
  ) {
    this.emit('mylistUpdated', lists)
  }

  /**
   * My list toggled
   */
  mylistToggled(id: string) {
    this.emit('listToggled', id)
  }

  /**
   * Music info toggled
   */
  musicToggled() {
    this.emit('musicToggled')
  }

  /**
   * Manually change progress
   * @param progress progress
   */
  setProgress(progress: number, maxPlayTime?: number) {
    this.emit('setProgress', progress, maxPlayTime)
  }

  /**
   * Set volume level
   * @param volume volume level
   */
  setVolume(volume: number) {
    this.emit('setVolume', volume)
  }

  /**
   * Set whether to mute
   * @param isMute whether to mute
   */
  setVolumeIsMute(isMute: boolean) {
    this.emit('setVolumeIsMute', isMute)
  }

  play() {
    this.emit('play')
  }

  pause() {
    this.emit('pause')
  }

  stop() {
    this.emit('stop')
  }

  error() {
    this.emit('error')
  }

  playerPlaying() {
    this.emit('playerPlaying')
  }

  playerPause() {
    this.emit('playerPause')
  }

  // playerStop() {
  //   this.emit('playerStop')
  // }

  playerEnded() {
    this.emit('playerEnded')
  }

  playerError() {
    this.emit('playerError')
  }

  // playerLoadeddata() {
  //   this.emit('playerLoadeddata')
  // }

  playerLoadstart() {
    this.emit('playerLoadstart')
  }

  // playerCanplay() {
  //   this.emit('playerCanplay')
  // }

  playerEmptied() {
    this.emit('playerEmptied')
  }

  playerWaiting() {
    this.emit('playerWaiting')
  }

  picUpdated() {
    this.emit('picUpdated')
  }

  webdavPicUpdated(musicId: string, picUrl: string) {
    this.emit('webdavPicUpdated', musicId, picUrl)
  }

  lyricUpdated() {
    this.emit('lyricUpdated')
  }

  lyricOffsetUpdate() {
    this.emit('lyricOffsetUpdate')
  }

  myListMusicUpdate(ids: string[]) {
    if (!ids.length) return
    this.emit('myListMusicUpdate', ids)
  }

  downloadListUpdate() {
    this.emit('downloadListUpdate')
  }

  musicInfoUpdate(musicInfo: LX.Music.MusicInfo) {
    this.emit('musicInfoUpdate', musicInfo)
  }

  playHistoryUpdated() {
    this.emit('playHistoryUpdated')
  }

  playStatsUpdated() {
    this.emit('playStatsUpdated')
  }

  webdavSyncChanged(
    domain:
      | 'lists'
      | 'playStats'
      | 'downloadTasks'
      | 'settings'
      | 'themes'
      | 'images'
      | 'cookies'
      | 'webAccounts'
  ) {
    this.emit('webdavSyncChanged', domain)
  }

  changeMenuVisible(visible: boolean) {
    this.emit('changeMenuVisible', visible)
  }

  /**
   * Search type changed event
   * @param type
   */
  searchTypeChanged(type: SearchType) {
    this.emit('searchTypeChanged', type)
  }

  searchDeepLink(keyword: string, source: string, type: string) {
    this.emit('searchDeepLink', keyword, source, type)
  }

  openSonglistImport() {
    this.emit('openSonglistImport')
  }

  /**
   * 切换到「我的列表」的内联子视图（歌单 / 排行榜 / 本地音乐）。
   * 新版布局（v2/v3）下这三个页面不在主页翻页列表里（Home/Vertical/Main 的 visibleNavs 会过滤掉），
   * 只能从「我的列表」进入；深链「通过链接导入歌单」等外部入口需要这条通道。
   */
  openMylistNavTarget(navId: 'nav_songlist' | 'nav_top' | 'nav_local_music') {
    this.emit('openMylistNavTarget', navId)
  }

  /**
   * 打开「我的列表」下的某个具体列表（试听列表 / 我的收藏 / 自建列表）。
   * 侧边栏「我的列表」子菜单使用：需要显式表达「进入这个列表」的意图。
   * 不能只依赖 setActiveList 的取值变化 —— core/list.ts 在 id 未变化时会提前 return
   * 且不发 mylistToggled，而 FlatListUI 正是靠该事件把卡片总览切到列表详情，
   * 于是会出现「点了具体列表却只停在『我的列表』总览」的问题。
   */
  openMyList(listId: string) {
    this.emit('openMyList', listId)
  }

  async jumpListPosition() {
    const playMusicInfo = playerState.playMusicInfo
    let listId = playMusicInfo.listId
    const rawMusicInfo = playMusicInfo.musicInfo
    const musicInfo =
      rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo

    if (isOneDriveMusicInfo(musicInfo)) {
      if (commonState.navActiveId !== 'nav_onedrive') setNavActiveId('nav_onedrive')
      setTimeout(() => {
        this.emit('jumpOneDrivePosition')
      }, 200)
      return
    }

    if (isLocalMusicInfo(musicInfo)) {
      if (commonState.navActiveId !== 'nav_local_music') setNavActiveId('nav_local_music')
      setTimeout(() => {
        this.emit('jumpLocalPosition')
      }, 200)
      return
    }

    if (!listId || !musicInfo) {
      // 没有任何列表信息，只能退化成「我的列表」
      setJumpIntent({ source: '', kind: 'userList' })
      if (commonState.navActiveId === 'nav_love') {
        this.emit('jumpListPosition')
      } else {
        setNavActiveId('nav_love')
        setTimeout(() => this.emit('jumpListPosition'), 200)
      }
      return
    }

    if (listId === LIST_IDS.TEMP) {
      listId = listState.tempListMeta.id
    }

    const currentComponentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (!currentComponentId) return

    let navigatedToDetail = false
    const currentComponent = commonState.componentIds[commonState.componentIds.length - 1]

    if (listId.startsWith('artist_detail_')) {
      const artistId = listId.replace('artist_detail_', '')
      if (currentComponent?.name !== COMPONENT_IDS.ARTIST_DETAIL) {
        /*
          ⚠️ 这个后缀同时被当成 id 和 mid 传下去，而 QQ 的 `GetHomepageHeader` 只认 mid。
          旧版本把数字 id 写进了列表 ID（`artist_detail_4558`），直接当 mid 传会让接口
          返回 req.code 26009 → 歌手详情重试 3 次后失败，页面「不加载」。
          这里从歌曲自带的 `artists[0].mid` 兜底纠正（网易 / 酷狗认的就是 id，不受影响）。
        */
        const txArtistMid =
          musicInfo.source === 'tx' ? (musicInfo as any)?.artists?.[0]?.mid || '' : ''
        navigations.pushArtistDetailScreen(currentComponentId, {
          id: artistId,
          mid: txArtistMid || artistId,
          name: musicInfo.singer,
          source: musicInfo.source as string,
          picUrl:
            (musicInfo as any)?.meta?.artistPic ||
            (musicInfo as any)?.picUrl ||
            (txArtistMid
              ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${txArtistMid}.jpg`
              : ''),
        })
        navigatedToDetail = true
      }
    } else if (listId.startsWith('album_')) {
      const albumId = listId.replace('album_', '')
      if (currentComponent?.name !== COMPONENT_IDS.ALBUM_DETAIL_SCREEN) {
        const albumMid =
          (musicInfo as any)?.meta?.albumMid || (musicInfo as any)?.albumMid || albumId
        navigations.pushAlbumDetailScreen(currentComponentId, {
          id: albumId,
          mid: albumMid,
          name: musicInfo.meta?.albumName || '',
          source: musicInfo.source as LX.OnlineSource,
        })
        navigatedToDetail = true
      }
    } else if (listId === 'similar_songs_list') {
      if (currentComponent?.name !== COMPONENT_IDS.SIMILAR_SONGS_SCREEN) {
        const cache = await getDailyRecCache()
        const allSimilarSongs = cache?.items.flatMap((item) => item.similarSongs) ?? []
        if (allSimilarSongs.length === 0) {
          toast('找不到相似歌曲列表')
          return
        }
        const uniqueSongs = Array.from(
          new Map(allSimilarSongs.map((song) => [song.id, song])).values()
        )
        navigations.pushSimilarSongsScreen(currentComponentId, uniqueSongs)
        navigatedToDetail = true
      }
    } else {
      // 其余全部走「跳转意图」：算出来要跳到哪个平台的哪张子列表，交给平台页消费。
      const target = resolveJumpTarget(listId)
      if (!target) {
        toast('无法定位当前歌曲所在的列表')
        return
      }
      setJumpIntent(target.intent)
      // 「我的列表」沿用旧的布尔位：FlatListUI / NewListUI / CategoryList 靠它从卡片墙切进
      // 具体列表，MusicList/List 靠它决定打开哪个列表。只在真的需要切 nav 时置位，避免残留。
      if (target.intent.kind === 'userList' && commonState.navActiveId !== target.navId) {
        global.lx.jumpMyListPosition = true
      }
      // navActiveId 相同时 setNavActiveId 内部会去重，这里可以无条件调用。
      setNavActiveId(target.navId)
    }

    setTimeout(
      () => {
        console.log('[appEvent] emitting jumpListPosition')
        this.emit('jumpListPosition')
      },
      navigatedToDetail ? 500 : 200
    )
  }

  changeLoveListVisible(visible: boolean) {
    this.emit('changeLoveListVisible', visible)
  }

  showSonglistTagList(source: SonglistSource, activeId: string) {
    this.emit('showSonglistTagList', source, activeId)
  }

  hideSonglistTagList() {
    this.emit('hideSonglistTagList')
  }

  songlistTagInfoChange(name: string, id: string) {
    this.emit('songlistTagInfoChange', name, id)
  }

  selectSyncMode(mode: LX.Sync.ModeType) {
    this.emit('selectSyncMode', mode)
  }

  showArtistSelector(artists: any[], onSelect: (artist: any) => void) {
    this.emit('showArtistSelector', artists, onSelect)
  }

  triggerSearch(text: string) {
    this.emit('triggerSearch', text)
  }
  triggerContextSearch(
    scope: 'mylist' | 'local' | 'webdav' | 'onedrive' | 'setting',
    text: string
  ) {
    this.emit('triggerContextSearch', scope, text)
  }

  openLocalMusicSearchResult(kind: 'local-folder' | 'local-album' | 'local-artist', value: string) {
    this.emit('openLocalMusicSearchResult', kind, value)
  }

  openSettingGroup(groupId: string) {
    this.emit('openSettingGroup', groupId)
  }

  /**
   * 设置「单节独占」详情关闭（样式四「我的 → 插件管理」跳进来的那个只含一个
   * Section 的详情层）。内容层据此切回「我的」tab 并还原 nav 页，而不是停在设置分组列表。
   */
  settingSoloBack() {
    this.emit('settingSoloBack')
  }

  download_list_changed() {
    this.emit('download_list_changed')
  }
  download_task_add(task: DownloadTask) {
    this.emit('download_task_add', task)
  }
  download_progress_update(payload: { id: string; progress: DownloadTask['progress'] }) {
    this.emit('download_progress_update', payload)
  }
  download_status_update(payload: {
    id: string
    status: DownloadTask['status']
    errorMsg?: string
  }) {
    this.emit('download_status_update', payload)
  }
  download_metadata_update(payload: {
    id: string
    metadataStatus: DownloadTask['metadataStatus']
  }) {
    this.emit('download_metadata_update', payload)
  }
  download_quality_update(payload: { id: string; quality: string }) {
    this.emit('download_quality_update', payload)
  }
  show_download_ball() {
    this.emit('show_download_ball')
  }
  showVideoPlayer(url: string) {
    this.emit('showVideoPlayer', url)
  }
  playlist_updated(data: { source: string; listId: string }) {
    this.emit('playlist_updated', data)
  }

  jumpOneDrivePosition() {
    this.emit('jumpOneDrivePosition')
  }

  jumpLocalPosition() {
    this.emit('jumpLocalPosition')
  }

  showPlaylist() {
    this.emit('showPlaylist')
  }

  switchToLyricPage() {
    this.emit('switchToLyricPage')
  }
}

type EventMethods = Omit<EventType, keyof Event>

declare class EventType extends AppEvent {
  on<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
  off<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
}

export type AppEventTypes = Omit<EventType, keyof Omit<Event, 'on' | 'off'>>
export const createAppEventHub = (): AppEventTypes => {
  return new AppEvent()
}
