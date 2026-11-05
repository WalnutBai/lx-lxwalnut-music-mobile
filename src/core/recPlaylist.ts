import { addListMusics, clearListMusics, createUserList, getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { normalizeOnlineMusicInfo } from '@/utils'

export const recSongsCache = new Map<string, LX.Music.MusicInfo[]>()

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

  const exists = listState.userList.some((list) => list.id === id)
  step(`exists=${exists}`)
  if (!exists) {
    await createUserList(listState.userList.length, [
      { id, name, locationUpdateTime: null, origin: 'created' },
    ])
    step('list_created')
  } else {
    await clearListMusics([id])
    step('list_cleared')
  }

  
  recSongsCache.set(id, finalSongs)

  await addListMusics(id, finalSongs, 'bottom')
  step('bulk_write_done')

  void (async () => {
    try {
      const written = await getListMusics(id)
      if (written.length < finalSongs.length) {
        const have = new Set(written.map((song) => keyOf(song)))
        for (const song of finalSongs) {
          const key = keyOf(song)
          if (have.has(key)) continue
          have.add(key)
          await addListMusics(id, [song], 'bottom')
        }
        step(`background_rewrite_done (${written.length} -> ${have.size})`)
      }
      global.app_event.myListMusicUpdate([id])
    } catch (err: any) {
      console.warn(`[LIST][rec_playlist] background_rewrite_failed: ${err?.message ?? err}`)
    }
  })()

  return id
}
