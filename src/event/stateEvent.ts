import Event from './Event'
import type { InitState as CommonState } from '@/store/common/state'
import type { InitState as ListState } from '@/store/list/state'
import type { InitState as PlayerState } from '@/store/player/state'
import type { InitState as VersionState } from '@/store/version/state'
import type { InitState as AnnouncementState } from '@/store/announcement/state'
import { type I18n } from '@/lang'

// {
//   // sync: {
//   //   send_action_list: 'send_action_list',
//   //   handle_action_list: 'handle_action_list',
//   //   send_sync_list: 'send_sync_list',
//   //   handle_sync_list: 'handle_sync_list',
//   // },
// }

export class StateEvent extends Event {
  configUpdated(keys: Array<keyof LX.AppSetting>, setting: Partial<LX.AppSetting>) {
    this.emit('configUpdated', keys, setting)
  }
  wyLikedListChanged() {
    this.emit('wyLikedListChanged')
  }
  txLikedListChanged() {
    this.emit('txLikedListChanged')
  }
  kgLikedListChanged() {
    this.emit('kgLikedListChanged')
  }
  wyFollowedListChanged() {
    this.emit('wyFollowedListChanged')
  }
  wySubscribedAlbumsChanged() {
    this.emit('wySubscribedAlbumsChanged')
  }
  wySubscribedPlaylistsChanged() {
    this.emit('wySubscribedPlaylistsChanged')
  }
  txSubscribedPlaylistsChanged() {
    this.emit('txSubscribedPlaylistsChanged')
  }
  txSubscribedAlbumsChanged() {
    this.emit('txSubscribedAlbumsChanged')
  }
  kgSubscribedPlaylistsChanged() {
    this.emit('kgSubscribedPlaylistsChanged')
  }

  languageChanged(locale: I18n['locale']) {
    this.emit('languageChanged', locale)
  }

  fontSizeUpdated(size: number) {
    this.emit('fontSizeUpdated', size)
  }

  statusbarHeightUpdated(size: number) {
    this.emit('statusbarHeightUpdated', size)
  }

  apiSourceUpdated(source: LX.AppSetting['common.apiSource']) {
    this.emit('apiSourceUpdated', source)
  }

  themeUpdated(theme: LX.ActiveTheme) {
    this.emit('themeUpdated', theme)
  }

  bgPicUpdated(bgPic: string | null) {
    this.emit('bgPicUpdated', bgPic)
  }
  playlistTitleUpdated(title: string | null) {
    this.emitSync('playlistTitleUpdated', title)
  }
  settingDetailTitleUpdated(title: string | null) {
    this.emitSync('settingDetailTitleUpdated', title)
  }
  settingDetailBackRequested() {
    this.emit('settingDetailBackRequested')
  }

  playerMusicInfoChanged(musicInfo: PlayerState['musicInfo']) {
    this.emit('playerMusicInfoChanged', musicInfo)
  }

  playMusicInfoChanged(playMusicInfo: PlayerState['playMusicInfo']) {
    this.emit('playMusicInfoChanged', playMusicInfo)
  }

  playInfoChanged(playInfo: PlayerState['playInfo']) {
    this.emit('playInfoChanged', playInfo)
  }

  playStateTextChanged(text: PlayerState['statusText']) {
    this.emit('playStateTextChanged', text)
  }

  playStateChanged(state: PlayerState['isPlay']) {
    this.emit('playStateChanged', state)
  }

  playProgressChanged(progress: PlayerState['progress']) {
    this.emit('playProgressChanged', progress)
  }

  playPlayedListChanged(playedList: PlayerState['playedList']) {
    this.emit('playPlayedListChanged', playedList)
  }

  playTempPlayListChanged(tempPlayList: PlayerState['tempPlayList']) {
    this.emit('playTempPlayListChanged', tempPlayList)
  }

  playQualityChanged(quality: LX.Quality) {
    this.emit('playQualityChanged', quality)
  }

  /**
   * 我的列表更新
   */
  mylistUpdated(
    lists: Array<LX.List.MyDefaultListInfo | LX.List.MyLoveListInfo | LX.List.UserListInfo>
  ) {
    this.emit('mylistUpdated', lists)
  }

  /**
   * 我的列表切换
   */
  mylistToggled(id: string) {
    this.emit('mylistToggled', id)
  }

  fetchingListStatusUpdated(fetchingListStatus: ListState['fetchingListStatus']) {
    this.emit('fetchingListStatusUpdated', fetchingListStatus)
  }

  syncStatusUpdated(status: LX.Sync.Status) {
    this.emit('syncStatusUpdated', status)
  }

  versionInfoUpdated(info: VersionState['versionInfo']) {
    this.emit('versionInfoUpdated', info)
  }

  versionInfoIgnoreVersionUpdated(version: VersionState['ignoreVersion']) {
    this.emit('versionInfoIgnoreVersionUpdated', version)
  }

  versionDownloadProgressUpdated(progress: VersionState['progress']) {
    this.emit('versionDownloadProgressUpdated', progress)
  }

  componentIdsUpdated(ids: CommonState['componentIds']) {
    this.emit('componentIdsUpdated', ids)
  }

  navActiveIdUpdated(id: CommonState['navActiveId']) {
    this.emit('navActiveIdUpdated', id)
  }

  sourceNamesUpdated(names: CommonState['sourceNames']) {
    this.emit('sourceNamesUpdated', names)
  }

  /**
   * 「子页面整屏覆盖」请求变化。
   * 歌单详情这类以覆盖层形态打开、需要完全接管整屏的页面，打开时登记请求、
   * 关闭时释放；首页顶栏据此隐藏（让覆盖层像歌手详情页一样独立）。
   */
  fullscreenDetailUpdated(counts: CommonState['fullscreenDetailCounts']) {
    this.emitSync('fullscreenDetailUpdated', counts)
  }

  announcementUpdated(info: AnnouncementState) {
    this.emit('announcementUpdated', info)
  }
}

type EventMethods = Omit<EventType, keyof Event>

declare class EventType extends StateEvent {
  on<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
  off<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
}

export type StateEventTypes = Omit<EventType, keyof Omit<Event, 'on' | 'off'>>
export const createStateEventHub = (): StateEventTypes => {
  return new StateEvent()
}
