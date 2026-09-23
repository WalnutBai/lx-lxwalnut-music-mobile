// import { dateFormat } from '@/utils/common'
import { getListUpdateInfo, saveListUpdateInfo } from '@/utils/data'
import { addListMusics, overwriteListMusics, setFetchingListStatus } from './list'
import { forEachListDetailPage, getListDetailAll } from '@/core/songlist'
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
    // ⚠️ 逐页落库的两种写法都是坑，这里用「分批」折中：
    //
    // ① `void addListMusics(...)`（不 await）—— 几十页写入并发冲进同一个列表，
    //    每次落库都是「读-改-写」，互相覆盖后只剩最后几页 → 2000 首更新完只剩 170 首。
    // ② 每页都 `await addListMusics(...)` —— 数据对了，但每次落库都会做
    //    全量 JSON 深拷贝（applyListOperation: `JSON.parse(JSON.stringify(data))`）
    //    + 全量写盘（checkUpdateList → saveListMusics）+ 全量操作日志写盘
    //    （logOperation 每次把整个队列序列化）。67 页 = 67 次全量拷贝，
    //    净写入量约 6.8 万首的对象序列化 → 「更新时间巨长」。
    //
    // 所以按 BATCH_PAGES 攒够再写一次：既把全量拷贝次数从 67 降到 ~7，
    // 又保留了「中途失败不至于全丢 + 界面渐进增长」。
    //
    // 排行榜（board__）仍走一次性拉取：它的 total 很小且接口语义不同。
    const BATCH_PAGES = 10 // 10 页 × 30 首 = 300 首落一次库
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
        // 先清空，避免旧歌和新歌混在一起（分批 append 无法做整体去重）
        await overwriteListMusics(targetListInfo.id, [])
        let buffer: LX.Music.MusicInfoOnline[] = []
        let bufferPages = 0
        // 排序取证：第一页就是写进本地列表的头 10 首
        let head: LX.Music.MusicInfoOnline[] = []
        const stat = await forEachListDetailPage(
          targetListInfo.source,
          getSourceListId(targetListInfo.source, sourceListId),
          async (pageList) => {
            if (!head.length) head = pageList
            buffer.push(...pageList)
            bufferPages++
            if (bufferPages < BATCH_PAGES) return
            const batch = buffer
            buffer = []
            bufferPages = 0
            await addListMusics(targetListInfo.id, batch, 'bottom')
          },
          true
        )
        // 收尾：把最后不足一批的补上
        if (buffer.length) await addListMusics(targetListInfo.id, buffer, 'bottom')
        // 排序取证④：本地副本写入完成后的头 10 首（应与「逐页拉取完成」完全一致）
        logListHead(
          '更新歌单写入完成',
          head,
          `listId=${targetListInfo.id} source=${targetListInfo.source} pages=${stat.pages} total=${stat.total} costMs=${stat.costMs}`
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
