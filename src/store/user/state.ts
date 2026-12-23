export interface FollowedArtistInfo {
  id: string | number
  name: string
  alias: string[] | null
  albumSize: number
  picUrl: string
  img1v1Url: string
  songNum?: number
}
export interface SubscribedAlbumInfo {
  id: string | number
  name: string
  picUrl: string
  artists: Array<{ id: string | number; name: string }>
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
  subscribed?: boolean
  specialType?: number | string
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
  isFavorites?: boolean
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
  tx_playlist_account_version: number | null
  tx_subscribed_albums: SubscribedAlbumInfo[]
  kg_liked_song_ids: Set<string>
  kg_liked_files: { accountVersion: number; listId: string; ids: Map<string, number> } | null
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
  tx_playlist_account_version: null,
  tx_subscribed_albums: [],
  kg_liked_song_ids: new Set(),
  kg_liked_files: null,
  kg_subscribed_playlists: [],
}

export const getCachedOwnedPlaylist = (
  accountVersion: number,
  matches: (playlist: TxPlaylistInfo) => boolean
) =>
  state.tx_playlist_account_version === accountVersion
    ? state.tx_subscribed_playlists.find((item) => item.isCollected === false && matches(item))
    : undefined

export default state
