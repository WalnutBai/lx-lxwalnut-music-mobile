import getTxMusicInfo from './musicInfo'
import { updateListMusics } from '@/core/list'
import playerState from '@/store/player/state'
import { allMusicList } from '@/utils/listManage'

const fetchingDetails = new Set()

/**
 * 播放时按需拉取 QQ 单曲完整音质详情，并合并进已有信息
 * 解决历史本地列表歌曲音质元数据陈旧（仅 128k/320k/flac，缺少 master/atmos）的问题
 * 逻辑与 wy/musicDetail.js 的 fetchAndApplyDetailedQuality 对齐：
 *   1. 从内存列表中查找最新对象（避免覆盖其他流程已更新的数据）
 *   2. 调用 get_song_detail_yqq 接口获取完整音质档位
 *   3. 合并进 meta.qualitys / meta._qualitys 并打 _full 标记
 *   4. 通过 updateListMusics 回写所有包含该歌曲的本地列表
 *   5. 若正是当前播放歌曲，同步更新播放对象
 */
export const fetchAndApplyTxDetailedQuality = async (musicInfo, retryNum = 0, silent = false) => {
  let latestMusicInfo = null
  for (const list of allMusicList.values()) {
    const found = list.find(item => item.id === musicInfo.id)
    if (found) {
      latestMusicInfo = found
      break
    }
  }
  const currentMusicInfo = latestMusicInfo || musicInfo
  if (currentMusicInfo.meta?._full) return currentMusicInfo

  // 与 core/music/utils.ts [TX songmid fallback] 使用同一解析链
  const songmid = currentMusicInfo.meta?.songmid
    || currentMusicInfo.songmid
    || currentMusicInfo.meta?.songId
    || currentMusicInfo.meta?.id
    || currentMusicInfo.id
  if (!songmid) return currentMusicInfo

  const fetchKey = String(songmid)
  if (fetchingDetails.has(fetchKey) && retryNum === 0) return currentMusicInfo
  if (retryNum === 0) fetchingDetails.add(fetchKey)

  try {
    const detail = await getTxMusicInfo(String(songmid))
    if (!detail || !detail._types || !Object.keys(detail._types).length) {
      throw new Error('获取歌曲音质信息失败')
    }

    const oldMeta = currentMusicInfo.meta || {}
    const newTypes = Object.keys(detail._types).map(type => ({
      type,
      size: detail._types[type].size,
    }))
    const newMeta = {
      ...oldMeta,
      ...(detail.songmid ? { songmid: detail.songmid } : {}),
      ...(detail.strMediaMid ? { strMediaMid: detail.strMediaMid } : {}),
      ...(detail.songId ? { songId: detail.songId } : {}),
      ...(detail.vid ? { vid: detail.vid } : {}),
      ...(detail.albumMid ? { albumMid: detail.albumMid } : {}),
      ...(detail.albumId ? { albumId: detail.albumId } : {}),
      ...(detail.albumName ? { albumName: detail.albumName } : {}),
      qualitys: newTypes,
      _qualitys: detail._types,
      _full: true,
    }
    const updatedMusicInfo = {
      ...currentMusicInfo,
      meta: newMeta,
      types: newTypes,
      _types: detail._types,
    }

    // 回写所有包含该歌曲的本地列表
    const listIdsToUpdate = []
    for (const [listId, list] of allMusicList.entries()) {
      if (list.some(item => item.id === currentMusicInfo.id)) listIdsToUpdate.push(listId)
    }
    if (listIdsToUpdate.length) {
      if (!silent) console.log('[TX详情] 回写本地列表:', listIdsToUpdate)
      void updateListMusics(listIdsToUpdate.map(id => ({ id, musicInfo: updatedMusicInfo })))
    } else if (!silent) {
      console.log('[TX详情] 本地列表未找到该歌曲，仅更新播放对象')
    }

    // 同步当前播放对象
    if (playerState.playMusicInfo.musicInfo?.id === currentMusicInfo.id) {
      if (!silent) console.log('[TX详情] 更新当前播放对象音质信息')
      playerState.playMusicInfo.musicInfo.meta = updatedMusicInfo.meta
    }

    fetchingDetails.delete(fetchKey)
    return updatedMusicInfo
  } catch (error) {
    if (++retryNum > 2) {
      console.error(`[TX详情] 获取 ${currentMusicInfo.name} 音质详情失败:`, error)
      fetchingDetails.delete(fetchKey)
      return { ...currentMusicInfo, meta: { ...currentMusicInfo.meta, _full: false } }
    }

    const delay = 200
    if (!silent) console.log(`[TX详情] 重试获取 ${currentMusicInfo.name} 音质详情 (第 ${retryNum} 次)`)
    await new Promise(resolve => setTimeout(resolve, delay))

    return fetchAndApplyTxDetailedQuality(currentMusicInfo, retryNum, silent)
  }
}

export default fetchAndApplyTxDetailedQuality
