import { addListMusics, createList, getListMusics, setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { forEachListDetailPage, getListDetail, getListDetailAll } from '@/core/songlist'
import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import syncSourceList, { getSourceListIdentity } from '@/core/syncSourceList'
import { confirmDialog, toMD5, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { logListHead } from '@/utils/debugLog'
import { type Source } from '@/store/songlist/state'

const getListId = (id: string, source: LX.OnlineSource) => `${source}__${id}`

/**
 * 判断某个在线歌单是否已经被收藏到「我的列表」。
 * 统一走 getSourceListIdentity 归一化比较（与 core/init/common.ts 的热更新匹配口径一致），
 * 避免因 sourceListId 存的是裸 id、而这里用 `source__id` 直接比对导致的失配。
 */
export const findCollectedList = (id: string, source: LX.OnlineSource) => {
  const identity = getSourceListIdentity(source, id)
  return listState.userList.find(
    (l) => l.source === source && getSourceListIdentity(source, l.sourceListId || '') === identity
  )
}

export const handlePlay = async (
  id: string,
  source: Source,
  list?: LX.Music.MusicInfoOnline[],
  index = 0
) => {
  const listId = getListId(id, source)
  let isPlayingList = false
  // console.log(list)
  if (!list?.length) {
    try {
      list = (await getListDetail(id, source, 1)).list
    } catch (err) {
      console.error('[handlePlay] 获取歌单详情失败:', err instanceof Error ? err.message : err)
      toast('获取歌单失败，请稍后重试')
      return
    }
  }
  if (list?.length) {
    await setTempList(listId, [...list])
    void playList(LIST_IDS.TEMP, index)
    isPlayingList = true
  }
  try {
    const fullList = await getListDetailAll(source, id)
    if (!fullList.length) return
    if (isPlayingList) {
      if (listState.tempListMeta.id == listId) {
        await setTempList(listId, [...fullList])
      }
    } else {
      await setTempList(listId, [...fullList])
      void playList(LIST_IDS.TEMP, index)
    }
  } catch (err) {
    console.error('[handlePlay] 获取完整歌单失败:', err instanceof Error ? err.message : err)
    if (!isPlayingList) {
      toast('获取歌单失败，请稍后重试')
    }
  }
}

export const handleCollect = async (id: string, source: Source, name: string) => {
  const listId = getListId(id, source)

  // 已收藏过 → 弹「是否更新」确认框，确认后只做增量同步，不再重复建列表
  const targetList = findCollectedList(id, source)
  if (targetList) {
    const confirm = await confirmDialog({
      message: global.i18n.t('duplicate_list_tip', { name: targetList.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
    })
    if (!confirm) return
    // 排序取证：详情页点「更新歌单」的触发点。目标本地列表 id/是否命中缓存都在这一行。
    console.log(
      `[歌单加载] 更新歌单触发(详情页) source=${source} id=${id} 本地列表=${targetList.id} name=${targetList.name}`
    )
    try {
      await syncSourceList(targetList)
      toast(global.i18n.t('list_update_success', { name: targetList.name }))
      // 排序取证⑤：写完之后把本地列表**读回来**打头部 —— 与「更新歌单写入完成」对照，
      // 可判定「落库这一层」有没有把顺序写错（而不是只看内存里那份）。
      void getListMusics(targetList.id)
        .then((musics) => {
          logListHead('更新歌单后本地列表(读回)', musics, `listId=${targetList.id}`)
        })
        .catch((err: unknown) => {
          console.log(
            `[歌单加载] 更新歌单后读回失败 listId=${targetList.id} reason=${
              err instanceof Error ? err.message : String(err)
            }`
          )
        })
    } catch (err: unknown) {
      log.error(
        `LIBRARY list_update_failed listId=${targetList.id} source=${targetList.source} stage=sync reason=${err instanceof Error ? err.message : String(err)}`
      )
      toast(global.i18n.t('list_update_error', { name: targetList.name }))
    }
    return
  }

  // 首次收藏：**分批边拉边落库**。
  // ⚠️ 两个反例（都踩过）：
  //  ① 先 getListDetailAll 拿全部再 createList —— 大歌单整表要串行拉完
  //     才落库，期间界面空白，体感就是「永久等待」。
  //  ② 每页都 `void addListMusics(...)`（不 await）—— 几十页写入并发冲进
  //     同一个列表互相覆盖，2000 首只活下来 170 首。
  // 而每页都 `await addListMusics(...)` 数据虽然对，但每次落库都会做
  // 全量 JSON 深拷贝 + 全量写盘 + 全量操作日志写盘，67 页 = 67 次全量拷贝
  // → 「更新时间巨长」。所以按 BATCH_PAGES 攒够再写一次。
  //
  // ⚠️ 异常必须自己兜住：本函数由 ActionBar 以 void 方式调用，
  // 一旦抛错就会变成 unhandled promise rejection（无提示、无日志）。
  const BATCH_PAGES = 10 // 10 页 × 30 首 = 300 首落一次库
  const newListId = `${source}_${toMD5(listId)}`
  let created = false
  try {
    await createList({
      name,
      id: newListId,
      list: [],
      source,
      sourceListId: id,
      origin: 'collected',
    })
    created = true
    toast(global.i18n.t('collect_success'))

    let buffer: LX.Music.MusicInfoOnline[] = []
    let bufferPages = 0
    const stat = await forEachListDetailPage(source, id, async (pageList) => {
      buffer.push(...pageList)
      bufferPages++
      if (bufferPages < BATCH_PAGES) return
      const batch = buffer
      buffer = []
      bufferPages = 0
      await addListMusics(newListId, batch, 'bottom')
    })
    if (buffer.length) await addListMusics(newListId, buffer, 'bottom')

    if (!stat.total) {
      // 拉了个空歌单：列表已经建出来了，明确告诉用户，别让人以为成功了
      toast(global.i18n.t('collect_failed'))
    }
  } catch (err: unknown) {
    log.error(
      `LIBRARY list_collect_failed id=${id} source=${source} listId=${newListId} created=${created} name="${name}" reason=${err instanceof Error ? err.message : String(err)}`
    )
    toast(global.i18n.t('collect_failed'))
  }
}
