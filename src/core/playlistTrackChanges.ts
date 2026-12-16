import { markPlaylistDetailStale } from './songlist'
import { getSourceListIdentity } from './syncSourceList'
import userState from '@/store/user/state'
import { getQQLikedSongKey } from '@/utils/musicSdk/tx/qqTrackIdentity'

export type PlaylistTrackSource = 'wy' | 'tx' | 'kg'

export const isSameWrittenPlaylist = (source: PlaylistTrackSource, left: string, right: string) => {
  const a = getSourceListIdentity(source, left)
  const b = getSourceListIdentity(source, right)
  if (a === b) return true
  if (source !== 'kg') return false
  return userState.kg_subscribed_playlists.some(({ id, listid }) => {
    const globalId = getSourceListIdentity(source, String(id))
    const numberId = String(listid)
    return (a === globalId && b === numberId) || (b === globalId && a === numberId)
  })
}

export interface PlaylistTrackChanges {
  source: PlaylistTrackSource
  listId: string
  added?: LX.Music.MusicInfoOnline[]
  removed?: LX.Music.MusicInfoOnline[]
  /** A write may change the server list without returning the individual track IDs. */
  unconfirmed?: boolean
  addedCount?: number
  likes?: boolean
}

export const playlistTrackKey = (source: PlaylistTrackSource, song: LX.Music.MusicInfo) => {
  if (source !== song.source) return song.id
  if (source === 'tx') return getQQLikedSongKey(song) || song.id
  if (song.source === 'kg' && song.meta.hash) return song.meta.hash.toLowerCase()
  return String(song.meta.songId || song.id)
}

export const applyPlaylistTrackChanges = <T extends LX.Music.MusicInfo>(
  list: T[],
  source: PlaylistTrackSource,
  changes: ReadonlyMap<string, T | null>
) => {
  const remaining = list.filter((song) => changes.get(playlistTrackKey(source, song)) !== null)
  const keys = new Set(remaining.map((song) => playlistTrackKey(source, song)))
  const added = Array.from(changes).flatMap(([key, song]) => (song && !keys.has(key) ? [song] : []))
  return added.length || remaining.length !== list.length ? [...remaining, ...added] : list
}

export const recordPlaylistTrackChanges = (changes: PlaylistTrackChanges) => {
  const into = new Map<string, LX.Music.MusicInfoOnline | null>()
  for (const song of changes.removed ?? []) into.set(playlistTrackKey(changes.source, song), null)
  for (const song of changes.added ?? []) into.set(playlistTrackKey(changes.source, song), song)
  return into
}

export const publishPlaylistTrackChanges = (changes: PlaylistTrackChanges) => {
  if (!changes.added?.length && !changes.removed?.length && !changes.unconfirmed) return
  const { source, listId } = changes
  markPlaylistDetailStale(source, listId)
  if (source === 'kg') {
    const matching = userState.kg_subscribed_playlists.find(
      ({ id, listid }) =>
        isSameWrittenPlaylist(source, listId, String(id)) ||
        isSameWrittenPlaylist(source, listId, String(listid))
    )
    if (matching) {
      markPlaylistDetailStale(source, String(matching.id))
      markPlaylistDetailStale(source, String(matching.listid))
    }
  }
  global.app_event.playlist_updated(changes)
}
