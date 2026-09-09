// import { dateFormat } from '@/utils/common'
import { getListUpdateInfo, saveListUpdateInfo } from '@/utils/data'
import { overwriteListMusics, setFetchingListStatus } from './list'
import { getListDetailAll } from '@/core/songlist'
import { getListDetailAll as getBoardListAll } from '@/core/leaderboard'
import { log } from '@/utils/log'

export const getSourceListIdentity = (source: LX.OnlineSource, sourceListId: string) => {
  if (source === 'tx') {
    return (
      sourceListId.match(/(?:^|[?&])id=(\d+)/)?.[1] ||
      sourceListId.match(/\/playlist\/(\d+)/)?.[1] ||
      sourceListId.replace(/^tx__/, '')
    )
  }
  if (source === 'wy') {
    return (
      sourceListId.match(/(?:^|[?&])id=(\d+)/)?.[1] ||
      sourceListId.match(/\/playlist\/(\d+)/)?.[1] ||
      sourceListId.replace(/^wy__/, '')
    )
  }
  if (source === 'kg') {
    return (
      sourceListId.match(/global_collection_id=([\w-]+)/)?.[1] ||
      sourceListId.replace(/^kg__|^collection_/, '')
    )
  }
  return sourceListId
}

const getSourceListId = (source: LX.OnlineSource, sourceListId: string) => {
  if (source !== 'tx' || !/[?&:/]/.test(sourceListId)) return sourceListId
  const match = sourceListId.match(/(?:^|[?&])id=(\d+)/)
  return match?.[1] || sourceListId
}

const fetchList = async (id: string, source: LX.OnlineSource, sourceListId: string) => {
  setFetchingListStatus(id, true)

  let promise
  if (/^board__/.test(sourceListId)) {
    const id = sourceListId.replace(/^board__/, '')
    promise = id
      ? getBoardListAll(id, true)
      : Promise.reject(new Error('id not defined: ' + sourceListId))
  } else {
    promise = getListDetailAll(source, getSourceListId(source, sourceListId), true)
  }
  return promise.finally(() => {
    setFetchingListStatus(id, false)
  })
}

export default async (targetListInfo: LX.List.UserListInfo) => {
  if (!targetListInfo.source || !targetListInfo.sourceListId) {
    throw new Error('收藏歌单缺少音源或源歌单ID')
  }

  try {
    const list = await fetchList(
      targetListInfo.id,
      targetListInfo.source,
      targetListInfo.sourceListId
    )
    await overwriteListMusics(targetListInfo.id, list)
    const updateInfo = await getListUpdateInfo()
    await saveListUpdateInfo({
      ...updateInfo,
      [targetListInfo.id]: {
        ...(updateInfo[targetListInfo.id] ?? { isAutoUpdate: false }),
        updateTime: Date.now(),
      },
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
    log.error('[歌单更新失败]', {
      listId: targetListInfo.id,
      source: targetListInfo.source,
      sourceListId: targetListInfo.sourceListId,
      error: message,
    })
    throw error
  }
}
