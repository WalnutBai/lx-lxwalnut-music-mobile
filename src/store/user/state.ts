export interface FollowedArtistInfo {
  id: string | number
  name: string
  alias: string[] | null
  albumSize: number
  picUrl: string
  img1v1Url: string
  /**
   * 歌曲数。网易「收藏歌手」接口（artist/sublist）不返回这个字段（只有 albumSize / mvSize），
   * 所以在列表页按需补拉歌手详情写入；补全前为 undefined（列表会省略「歌曲」这一段，而不是显示 0）。
   */
  songNum?: number
}
export interface SubscribedAlbumInfo {
  id: string | number
  name: string
  picUrl: string
  artists: Array<{ id: string | number, name: string }>
  publishTime: number
  size: number
}
export interface SubscribedPlaylistInfo {
  id: string | number
  userId: number
  name: string
  coverImgUrl: string
  trackCount: number
  description?: string
  /** 网易 user/playlist 原样透传：true = 收藏（订阅）的歌单，非自建 */
  subscribed?: boolean
}

export interface TxPlaylistInfo {
  id: string
  tid: number
  dirid: number
  name: string
  cover: string
  songCount: number
  desc: string
  isFavorites: boolean
  isCollected: boolean
}

export interface KgPlaylistInfo {
  id: string | number
  listid: number
  name: string
  cover: string
  songCount: number
  desc: string
  isCollected?: boolean
}

export interface InitState {
  wy_uid: string | null
  wy_liked_song_ids: Set<string>
  wy_followed_artists: FollowedArtistInfo[]
  wy_subscribed_albums: SubscribedAlbumInfo[]
  wy_subscribed_playlists: SubscribedPlaylistInfo[]
  wy_vip_type: number
  tx_liked_song_ids: Set<string>
  tx_subscribed_playlists: TxPlaylistInfo[]
  tx_subscribed_albums: SubscribedAlbumInfo[]
  kg_liked_song_ids: Set<string>
  kg_subscribed_playlists: KgPlaylistInfo[]
}
const state: InitState = {
  wy_uid: null,
  wy_liked_song_ids: new Set(),
  wy_followed_artists: [],
  wy_subscribed_albums: [],
  wy_subscribed_playlists: [],
  wy_vip_type: 0,
  tx_liked_song_ids: new Set(),
  tx_subscribed_playlists: [],
  tx_subscribed_albums: [],
  kg_liked_song_ids: new Set(),
  kg_subscribed_playlists: [],
}

export default state
