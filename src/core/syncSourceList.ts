import { getListUpdateInfo, saveListUpdateInfo } from '@/utils/data'
import { overwriteListMusics, setFetchingListStatus } from './list'
import { capturePlaylistDetailRead, getListDetailAll } from '@/core/songlist'
import { getListDetailAll as getBoardListAll } from '@/core/leaderboard'
import { log } from '@/utils/log'
import { logListHead } from '@/utils/debugLog'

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
    const sourceListId = targetListInfo.sourceListId
    console.log(
      `[LIST][load] update_start listId=${targetListInfo.id} name=${targetListInfo.name} source=${
        targetListInfo.source
      } sourceListId=${sourceListId} mode=${/^board__/.test(sourceListId) ? 'board' : 'normal'}`
    )
    if (!/^board__/.test(sourceListId)) {
      setFetchingListStatus(targetListInfo.id, true)
      try {
        const request = fetchList(targetListInfo.id, targetListInfo.source, sourceListId)
        const isFresh = capturePlaylistDetailRead(
          targetListInfo.source,
          getSourceListId(targetListInfo.source, sourceListId)
        )
        const list = await request
        if (!isFresh()) throw new Error('歌单读取期间发生修改，请重试')
        await overwriteListMusics(targetListInfo.id, list)
        logListHead(
          'update_write_done',
          list,
          `listId=${targetListInfo.id} source=${targetListInfo.source} total=${list.length}`
        )
      } finally {
        setFetchingListStatus(targetListInfo.id, false)
      }
    } else {
      const list = await fetchList(targetListInfo.id, targetListInfo.source, sourceListId)
      await overwriteListMusics(targetListInfo.id, list)
      logListHead(
        'update_write_done',
        list,
        `listId=${targetListInfo.id} source=${targetListInfo.source} mode=board`
      )
    }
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
    log.error(
      `SEARCH playlist_update_failed listId=${targetListInfo.id} source=${targetListInfo.source} sourceListId=${targetListInfo.sourceListId} reason=${message}`
    )
    throw error
  }
}
