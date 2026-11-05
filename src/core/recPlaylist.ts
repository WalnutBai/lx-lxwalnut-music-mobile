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
    if (__DEV__) console.log(`[recPlaylist] ${stage} id=${id}`)
  }
  step(`enter songs=${songs.length}`)
  if (!songs.length) return null

  // 去重：同一个 id 的歌在列表里会被当成同一首（表现为"写了 30 首只剩 1 首"）
  const normalized = normalizeOnlineMusicInfo(songs)
  const seen = new Set<string>()
  const unique = normalized.filter((song) => {
    const key = keyOf(song)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const finalSongs = unique.length ? unique : normalized
  step(`去重后=${unique.length} 采用=${finalSongs.length}`)
  if (!finalSongs.length) return null

  const exists = listState.userList.some((list) => list.id === id)
  step(`exists=${exists}`)
  if (!exists) {
    await createUserList(listState.userList.length, [
      { id, name, locationUpdateTime: null, origin: 'created' },
    ])
    step('列表已创建')
  } else {
    await clearListMusics([id])
    step('列表已清空')
  }

  // 先落内存：详情页优先读它，保证一次就能显示全（不依赖存储层回读）
  recSongsCache.set(id, finalSongs)

  await addListMusics(id, finalSongs, 'bottom')
  step('批量写入完成')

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
        step(`后台补写完成（原 ${written.length} → ${have.size}）`)
      }
      global.app_event.myListMusicUpdate([id])
    } catch (err: any) {
      console.warn(`[recPlaylist] 后台补写失败：${err?.message ?? err}`)
    }
  })()

  return id
}
