/**
 * QQ 歌曲 ID 自愈回写（方案一：按需修复）
 *
 * 背景：本地歌单中部分 tx 歌曲的 songmid 是废弃旧 ID（QQ 下架重上架会换新 mid），
 * 旧 mid 在详情接口永久查无此歌。批量加歌单时搜索兜底能拿到曲库现行身份
 * （新 songId / 新 mid），本工具负责把新身份回写进本地所有包含该歌的列表。
 *
 * 回写手法与 tx/musicDetail.js 的 fetchAndApplyTxDetailedQuality 对齐：
 *   1. 从内存列表（allMusicList）取最新对象，避免覆盖其他流程已更新的数据
 *   2. 替换 meta 身份字段（songmid/songId/strMediaMid/albumMid/albumName/vid）
 *      并用搜索结果的现行音质档位刷新 qualitys/_qualitys，清 _full 标记
 *   3. updateListMusics 回写所有包含该歌曲的列表
 *   4. 若正是当前播放歌曲，同步播放对象
 */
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

export interface TxFixedSong {
  oldMid: string
  fix: TxSearchFixInfo
}

/**
 * 将搜索兜底拿到的新身份回写进本地列表。
 * @param fixedSongs 旧 mid → 新身份 映射列表（来自 addSongToPlaylist 返回值）
 * @param selectedList 触发本次批量添加的本地歌曲（用于 oldMid → musicInfo.id 定位）
 * @returns 实际回写成功的歌曲数
 */
export const applyTxSongMetaFix = (
  fixedSongs: TxFixedSong[],
  selectedList: LX.Music.MusicInfo[]
): number => {
  // oldMid → 本地 musicInfo.id
  // ⚠️ 取值优先级必须与 MusicMultiAddModal 构造 songMeta 的 key 完全一致
  //（meta.mid || meta.songmid || meta.strMediaMid），否则 meta.mid 存在时回写静默跳过
  const idByMid = new Map<string, string>()
  for (const m of selectedList) {
    const meta = m.meta as any
    const mid = meta?.mid ?? meta?.songmid ?? meta?.strMediaMid
    if (mid) idByMid.set(String(mid), m.id)
  }
  console.log(`[TX_BATCH_ADD][FIX] event=start fixedCount=${fixedSongs.length} selectedCount=${selectedList.length} mappedCount=${idByMid.size}`)

  let fixedCount = 0
  for (const { oldMid, fix } of fixedSongs) {
    const musicId = idByMid.get(String(oldMid))
    if (!musicId) {
      console.log(`[TX_BATCH_ADD][FIX] event=locate_miss oldMid=${oldMid} reason=no_matching_local_entry`)
      continue
    }

    // 从内存列表取最新对象（避免覆盖其他流程已更新的数据）
    let latestMusicInfo: LX.Music.MusicInfo | null = null
    for (const list of allMusicList.values()) {
      const found = list.find(item => item.id === musicId)
      if (found) {
        latestMusicInfo = found
        break
      }
    }
    if (!latestMusicInfo) continue

    const oldMeta = (latestMusicInfo.meta || {}) as any
    const newTypes = fix.types?.length
      ? fix.types.map(type => ({ type: type.type, size: type.size }))
      : oldMeta.qualitys
    const newMeta = {
      ...oldMeta,
      songmid: fix.songmid,
      songId: fix.songId,
      ...(fix.strMediaMid ? { strMediaMid: fix.strMediaMid } : {}),
      ...(fix.albumMid ? { albumMid: fix.albumMid } : {}),
      ...(fix.albumName ? { albumName: fix.albumName } : {}),
      ...(fix.vid ? { vid: fix.vid } : {}),
      // 档位换为曲库现行数据；_full 清掉，让播放时的详情刷新按新 mid 重跑
      ...(fix.types?.length ? { qualitys: newTypes, _qualitys: fix._types } : {}),
      _full: false,
    }
    const updatedMusicInfo = {
      ...latestMusicInfo,
      meta: newMeta,
      ...(fix.types?.length ? { types: newTypes, _types: fix._types } : {}),
    }

    // 回写所有包含该歌曲的本地列表
    const listIdsToUpdate: string[] = []
    for (const [listId, list] of allMusicList.entries()) {
      if (list.some(item => item.id === musicId)) listIdsToUpdate.push(listId)
    }
    if (listIdsToUpdate.length) {
      void updateListMusics(listIdsToUpdate.map(id => ({ id, musicInfo: updatedMusicInfo })))
      console.log(
        `[TX_BATCH_ADD][FIX] event=write oldMid=${oldMid} musicId=${musicId} newMid=${fix.songmid} newSongId=${fix.songId} lists=${listIdsToUpdate.length}`
      )
    } else {
      console.log(`[TX_BATCH_ADD][FIX] event=write_skip oldMid=${oldMid} musicId=${musicId} reason=no_list_contains_song`)
    }

    // 同步当前播放对象
    if (playerState.playMusicInfo.musicInfo?.id === musicId) {
      ;(playerState.playMusicInfo.musicInfo as any).meta = newMeta
    }
    fixedCount++
  }
  return fixedCount
}
