// import { dateFormat } from '@/utils/common'
import { getListUpdateInfo, saveListUpdateInfo } from '@/utils/data'
import { overwriteListMusics, setFetchingListStatus } from './list'
import { getListDetailAll } from '@/core/songlist'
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
    // 排序取证：更新歌单 = 把整张源歌单重写进「我的列表」里的本地副本。
    // 这条日志给出「谁被更新、源是谁、走哪条分支」，与下面的写入头 10 首配对看。
    console.log(
      `[歌单加载] 更新歌单开始 listId=${targetListInfo.id} name=${targetListInfo.name} source=${
        targetListInfo.source
      } sourceListId=${sourceListId} mode=${/^board__/.test(sourceListId) ? 'board' : 'normal'}`
    )
    if (!/^board__/.test(sourceListId)) {
      setFetchingListStatus(targetListInfo.id, true)
      try {
        // ⚠️ 失败安全：先在内存里拉齐整张源歌单，全部成功后才一次性覆写本地副本。
        //
        // 2026-09-24 修复回归：分批落库优化曾改成「先 overwriteListMusics(id, []) 清空、
        // 再逐页 append」，本意是避免新旧歌混在一起。副作用是拉取一旦失败
        // （网易风控 -462 / 断网 / Cookie 过期），本地副本已经被清成空列表 ——
        // 用户之前加载成功的记录被销毁，表现为「没登录就再也打不开歌单」。
        //
        // 旧版 lx-lxwalnut-music-mobile 的顺序是「先拉取、成功才覆写」，失败时
        // 本地数据原样保留，打开仍是上一次加载的内容。现恢复该顺序，且整表
        // 只做一次全量落库（相比逐页 67 次读-改-写反而更省）。
        const list = await fetchList(targetListInfo.id, targetListInfo.source, sourceListId)
        await overwriteListMusics(targetListInfo.id, list)
        logListHead(
          '更新歌单写入完成',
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
        '更新歌单写入完成',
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
