import { addListMusics, createList, getListMusics, playOnlineList, setTempList } from '@/core/list'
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
      console.error(
        '[LIST][handle_play] get_playlist_detail_failed:',
        err instanceof Error ? err.message : err
      )
      toast(global.i18n.t('songlist_fetch_failed_retry'))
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
    console.error(
      '[LIST][handle_play] get_full_playlist_failed:',
      err instanceof Error ? err.message : err
    )
    if (!isPlayingList) {
      toast(global.i18n.t('songlist_fetch_failed_retry'))
    }
  }
}

/**
 * Play a detail screen backed by an in-memory song array.
 *
 * Real local lists exist in the player's list registry, so they are played in place.
 * A home card reuses this screen under a virtual key (`home_card__...`) that the
 * registry never knows about: playing that key directly found no song and did
 * nothing, so it has to go through the temp list like an online list does.
 */
export const playLocalList = async (id: string, list: LX.Music.MusicInfoOnline[], index = 0) => {
  const stored = await getListMusics(id)
  if (stored.length) {
    void playList(id, index)
    return
  }
  await playOnlineList(id, [...list], index)
}

export const handleCollect = async (id: string, source: Source, name: string) => {
  const listId = getListId(id, source)

  const targetList = findCollectedList(id, source)
  if (targetList) {
    const confirm = await confirmDialog({
      message: global.i18n.t('duplicate_list_tip', { name: targetList.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
    })
    if (!confirm) return
    console.log(
      `[LIST][load] detail_page_update_triggered source=${source} id=${id} local_list=${targetList.id} name=${targetList.name}`
    )
    try {
      await syncSourceList(targetList)
      toast(global.i18n.t('list_update_success', { name: targetList.name }))
      void getListMusics(targetList.id)
        .then((musics) => {
          logListHead('read_back_after_update', musics, `listId=${targetList.id}`)
        })
        .catch((err: unknown) => {
          console.log(
            `[LIST][load] read_back_after_update_failed listId=${targetList.id} reason=${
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

  //
  const BATCH_PAGES = 10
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
      toast(global.i18n.t('collect_failed'))
    }
  } catch (err: unknown) {
    log.error(
      `LIBRARY list_collect_failed id=${id} source=${source} listId=${newListId} created=${created} name="${name}" reason=${err instanceof Error ? err.message : String(err)}`
    )
    toast(global.i18n.t('collect_failed'))
  }
}
