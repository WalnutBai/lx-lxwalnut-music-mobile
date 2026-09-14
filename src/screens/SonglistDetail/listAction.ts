import { createList, setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { getListDetail, getListDetailAll } from '@/core/songlist'
import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import syncSourceList, { getSourceListIdentity } from '@/core/syncSourceList'
import { confirmDialog, toMD5, toast } from '@/utils/tools'
import { log } from '@/utils/log'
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
      console.error('[handlePlay] 获取歌单详情失败:', err)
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
    console.error('[handlePlay] 获取完整歌单失败:', err)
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
    try {
      await syncSourceList(targetList)
      toast(global.i18n.t('list_update_success', { name: targetList.name }))
    } catch (err: unknown) {
      log.error('[歌单更新失败]', {
        listId: targetList.id,
        source: targetList.source,
        sourceListId: targetList.sourceListId,
        error: err instanceof Error ? (err.stack ?? err.message) : String(err),
      })
      toast(global.i18n.t('list_update_error', { name: targetList.name }))
    }
    return
  }

  // 首次收藏：整表拉取后建列表。
  // ⚠️ 这里必须自己兜住异常：本函数由 ActionBar 以 void 方式调用，
  // 一旦 getListDetailAll / createList 抛错就会变成 unhandled promise rejection，
  // 表现为点按钮「无交互、无日志、无报错」。2026-09-14 实测定位。
  try {
    const list = await getListDetailAll(source, id)
    await createList({
      name,
      id: `${source}_${toMD5(listId)}`,
      list,
      source,
      sourceListId: id,
      origin: 'collected',
    })
    toast(global.i18n.t('collect_success'))
  } catch (err: unknown) {
    log.error('[歌单收藏失败]', {
      id,
      source,
      name,
      error: err instanceof Error ? (err.stack ?? err.message) : String(err),
    })
    toast(global.i18n.t('collect_failed'))
  }
}
