import { normalizeOnlineMusicInfo } from '@/utils'

export const recSongsCache = new Map<string, LX.Music.MusicInfo[]>()
export const recPlaylistNames = new Map<string, string>()

const keyOf = (song: LX.Music.MusicInfo) => {
  const meta = (song as any)?.meta ?? {}
  const key =
    song?.id ||
    (song as any)?.songmid ||
    (song as any)?.songId ||
    meta.songmid ||
    meta.songId ||
    meta.musicId ||
    meta.hash ||
    ''
  return String(key) || `${song?.name ?? ''}__${song?.singer ?? ''}`
}

/*
  A recommendation list is a snapshot of what the API returned just now, not a
  user asset: it is overwritten on every tap and lost on restart. It therefore
  stays in memory only (read back by Mylist/MusicList through `recSongsCache`)
  and never becomes a user list -- creating one used to leave "daily
  recommendation" entries under "created by me" forever.
*/
export const saveSongsAsPlaylist = async (
  id: string,
  name: string,
  songs: LX.Music.MusicInfo[]
): Promise<string | null> => {
  const step = (stage: string) => {
    if (__DEV__) console.log(`[LIST][rec_playlist] ${stage} id=${id}`)
  }
  step(`enter songs=${songs.length}`)
  if (!songs.length) return null

  const normalized = normalizeOnlineMusicInfo(songs)
  const seen = new Set<string>()
  const unique = normalized.filter((song) => {
    const key = keyOf(song)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const finalSongs = unique.length ? unique : normalized
  step(`after_dedupe=${unique.length} adopted=${finalSongs.length}`)
  if (!finalSongs.length) return null

  recSongsCache.set(id, finalSongs)
  recPlaylistNames.set(id, name)
  step(`cache_only songs=${finalSongs.length}`)
  return id
}
