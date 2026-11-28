import { updateListMusics } from '@/core/list'
import playerState from '@/store/player/state'
import { allMusicList } from '@/utils/listManage'

export interface TxSearchFixInfo {
  songId: number
  songmid: string
  strMediaMid: string
  albumMid: string
  albumName: string
  name: string
  singer: string
  interval: string
  img: string
  vid: string
  types: Array<{ type: string; size: string }>
  _types: Record<string, { size: string }>
}

interface TxFixedSong {
  oldMid: string
  fix: TxSearchFixInfo
}

export const applyTxSongMetaFix = (
  fixedSongs: TxFixedSong[],
  selectedList: LX.Music.MusicInfo[]
): number => {
  const idByMid = new Map<string, string>()
  for (const m of selectedList) {
    const meta = m.meta as any
    const mid = meta?.mid ?? meta?.songmid ?? meta?.strMediaMid
    if (mid) idByMid.set(String(mid), m.id)
  }
  console.log(
    `[TX_BATCH_ADD][FIX] event=start fixedCount=${fixedSongs.length} selectedCount=${selectedList.length} mappedCount=${idByMid.size}`
  )

  let fixedCount = 0
  for (const { oldMid, fix } of fixedSongs) {
    const musicId = idByMid.get(String(oldMid))
    if (!musicId) {
      console.log(
        `[TX_BATCH_ADD][FIX] event=locate_miss oldMid=${oldMid} reason=no_matching_local_entry`
      )
      continue
    }

    let latestMusicInfo: LX.Music.MusicInfo | null = null
    for (const list of allMusicList.values()) {
      const found = list.find((item) => item.id === musicId)
      if (found) {
        latestMusicInfo = found
        break
      }
    }
    if (!latestMusicInfo) continue

    const oldMeta = (latestMusicInfo.meta || {}) as any
    const newTypes = fix.types?.length
      ? fix.types.map((type) => ({ type: type.type, size: type.size }))
      : oldMeta.qualitys
    const newMeta = {
      ...oldMeta,
      songmid: fix.songmid,
      songId: fix.songId,
      ...(fix.strMediaMid ? { strMediaMid: fix.strMediaMid } : {}),
      ...(fix.albumMid ? { albumMid: fix.albumMid } : {}),
      ...(fix.albumName ? { albumName: fix.albumName } : {}),
      ...(fix.vid ? { vid: fix.vid } : {}),
      ...(fix.types?.length ? { qualitys: newTypes, _qualitys: fix._types } : {}),
      _full: false,
    }
    const updatedMusicInfo = {
      ...latestMusicInfo,
      meta: newMeta,
      ...(fix.types?.length ? { types: newTypes, _types: fix._types } : {}),
    }

    const listIdsToUpdate: string[] = []
    for (const [listId, list] of allMusicList.entries()) {
      if (list.some((item) => item.id === musicId)) listIdsToUpdate.push(listId)
    }
    if (listIdsToUpdate.length) {
      void updateListMusics(listIdsToUpdate.map((id) => ({ id, musicInfo: updatedMusicInfo })))
      console.log(
        `[TX_BATCH_ADD][FIX] event=write oldMid=${oldMid} musicId=${musicId} newMid=${fix.songmid} newSongId=${fix.songId} lists=${listIdsToUpdate.length}`
      )
    } else {
      console.log(
        `[TX_BATCH_ADD][FIX] event=write_skip oldMid=${oldMid} musicId=${musicId} reason=no_list_contains_song`
      )
    }

    if (playerState.playMusicInfo.musicInfo?.id === musicId) {
      ;(playerState.playMusicInfo.musicInfo as any).meta = newMeta
    }
    fixedCount++
  }
  return fixedCount
}
