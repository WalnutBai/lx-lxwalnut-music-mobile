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
import type { MvPlaybackRequest } from '@/core/mv'

const TX_REC_SECTIONS: string[] = ['daily', 'guess', 'home', 'radar', 'songlist', 'newsong']

const USER_LIST_IDS: string[] = [
  LIST_IDS.DEFAULT,
  LIST_IDS.LOVE,
  LIST_IDS.TEMP,
  LIST_IDS.DOWNLOAD,
]

const resolveJumpTarget = (
  listId: string
): { intent: JumpIntent; navId: NAV_ID_Type } | null => {
  if (listId === 'search' || listId.startsWith('search__')) {
    return { intent: { source: '', kind: 'search' }, navId: 'nav_search' }
  }
  if (listId === 'play_history') {
    return { intent: { source: '', kind: 'playHistory' }, navId: 'nav_play_history' }
  }
  if (
    USER_LIST_IDS.includes(listId) ||
    listState.allList.some((item) => item.id === listId)
  ) {
    return { intent: { source: '', kind: 'userList' }, navId: 'nav_love' }
  }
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
  if (listId.startsWith('tx_daily_rec_')) {
    const section = listId.replace('tx_daily_rec_', '')
    if (!TX_REC_SECTIONS.includes(section)) return null
    return {
      intent: { source: 'tx', kind: 'dailyRec', section },
      navId: 'nav_tx_playlist',
    }
  }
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

  openMylistNavTarget(navId: 'nav_songlist' | 'nav_top' | 'nav_local_music') {
    this.emit('openMylistNavTarget', navId)
  }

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
      const target = resolveJumpTarget(listId)
      if (!target) {
        toast('无法定位当前歌曲所在的列表')
        return
      }
      setJumpIntent(target.intent)
      if (target.intent.kind === 'userList' && commonState.navActiveId !== target.navId) {
        global.lx.jumpMyListPosition = true
      }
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
  showVideoPlayer(request: string | MvPlaybackRequest) {
    this.emit('showVideoPlayer', request)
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
