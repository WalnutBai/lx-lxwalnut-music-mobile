import { getBatchMusicQualityInfo } from './quality_detail'
import { updateListMusics } from '@/core/list'
import playerState from '@/store/player/state'
import { allMusicList } from '@/utils/listManage'

const fetchingDetails = new Set()

/**
 * 播放时按需拉取酷狗单曲完整音质详情，并合并进已有信息
 * 解决历史本地列表歌曲音质元数据陈旧（缺 master/atmos/hires 及对应 hash）的问题
 * 逻辑与 wy/musicDetail.js、tx/musicDetail.js 对齐：
 *   1. 从内存列表中查找最新对象（避免覆盖其他流程已更新的数据）
 *   2. 调用 get_res_privilege 接口获取完整音质档位（viper_clear→master、viper_atmos→atmos）
 *   3. 合并进 meta.qualitys / meta._qualitys（含各档位 hash）并打 _full 标记
 *   4. 通过 updateListMusics 回写所有包含该歌曲的本地列表
 *   5. 若正是当前播放歌曲，同步更新播放对象
 */
export const fetchAndApplyKgDetailedQuality = async (musicInfo, retryNum = 0, silent = false) => {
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

  const hash = currentMusicInfo.meta?.hash || currentMusicInfo.hash
  if (!hash) return currentMusicInfo

  const fetchKey = String(hash)
  if (fetchingDetails.has(fetchKey) && retryNum === 0) return currentMusicInfo
  if (retryNum === 0) fetchingDetails.add(fetchKey)

  try {
    const requestObj = getBatchMusicQualityInfo([hash])
    const qualityInfoMap = await requestObj.promise
    const detail = qualityInfoMap[hash]
    if (!detail || !detail._types || !Object.keys(detail._types).length) {
      throw new Error('获取歌曲音质信息失败')
    }

    const oldMeta = currentMusicInfo.meta || {}
    const newTypes = Object.keys(detail._types).map(type => ({
      type,
      size: detail._types[type].size,
      hash: detail._types[type].hash,
    }))
    const newMeta = {
      ...oldMeta,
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
      if (!silent) console.log('[KG详情] 回写本地列表:', listIdsToUpdate)
      void updateListMusics(listIdsToUpdate.map(id => ({ id, musicInfo: updatedMusicInfo })))
    } else if (!silent) {
      console.log('[KG详情] 本地列表未找到该歌曲，仅更新播放对象')
    }

    // 同步当前播放对象
    if (playerState.playMusicInfo.musicInfo?.id === currentMusicInfo.id) {
      if (!silent) console.log('[KG详情] 更新当前播放对象音质信息')
      playerState.playMusicInfo.musicInfo.meta = updatedMusicInfo.meta
    }

    fetchingDetails.delete(fetchKey)
    return updatedMusicInfo
  } catch (error) {
    if (++retryNum > 2) {
      console.error(`[KG详情] 获取 ${currentMusicInfo.name} 音质详情失败:`, error)
      fetchingDetails.delete(fetchKey)
      return { ...currentMusicInfo, meta: { ...currentMusicInfo.meta, _full: false } }
    }

    const delay = 200
    if (!silent) console.log(`[KG详情] 重试获取 ${currentMusicInfo.name} 音质详情 (第 ${retryNum} 次)`)
    await new Promise(resolve => setTimeout(resolve, delay))

    return fetchAndApplyKgDetailedQuality(currentMusicInfo, retryNum, silent)
  }
}

export default fetchAndApplyKgDetailedQuality
