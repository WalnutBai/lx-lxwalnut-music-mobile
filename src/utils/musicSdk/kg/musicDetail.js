import { getBatchMusicQualityInfo } from './quality_detail'
import { updateListMusics } from '@/core/list'
import playerState from '@/store/player/state'
import { allMusicList } from '@/utils/listManage'

const fetchingDetails = new Set()

export const fetchAndApplyKgDetailedQuality = async (musicInfo, retryNum = 0, silent = false) => {
  let latestMusicInfo = null
  for (const list of allMusicList.values()) {
    const found = list.find((item) => item.id === musicInfo.id)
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
    const newTypes = Object.keys(detail._types).map((type) => ({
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

    const listIdsToUpdate = []
    for (const [listId, list] of allMusicList.entries()) {
      if (list.some((item) => item.id === currentMusicInfo.id)) listIdsToUpdate.push(listId)
    }
    if (listIdsToUpdate.length) {
      void updateListMusics(listIdsToUpdate.map((id) => ({ id, musicInfo: updatedMusicInfo })))
    }

    if (playerState.playMusicInfo.musicInfo?.id === currentMusicInfo.id) {
      playerState.playMusicInfo.musicInfo.meta = updatedMusicInfo.meta
    }

    fetchingDetails.delete(fetchKey)
    return updatedMusicInfo
  } catch (error) {
    if (++retryNum > 2) {
      console.error(
        `[KG详情] 获取 ${currentMusicInfo.name} 音质详情失败:`,
        error instanceof Error ? error.message : error
      )
      fetchingDetails.delete(fetchKey)
      return { ...currentMusicInfo, meta: { ...currentMusicInfo.meta, _full: false } }
    }

    const delay = 200
    await new Promise((resolve) => setTimeout(resolve, delay))

    return fetchAndApplyKgDetailedQuality(currentMusicInfo, retryNum, silent)
  }
}

export default fetchAndApplyKgDetailedQuality
