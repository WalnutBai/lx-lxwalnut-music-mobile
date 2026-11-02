import { addListMusics, createList, overwriteListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { getSourceListIdentity } from '@/core/syncSourceList'
import { confirmDialog, toast } from '@/utils/tools'
import { log } from '@/utils/log'

const getAlbumSourceListId = (albumId: string | number) => `album_${albumId}`

export const findCollectedAlbum = (albumId: string | number, source: LX.OnlineSource) => {
  const identity = getSourceListIdentity(source, getAlbumSourceListId(albumId))
  return listState.userList.find(
    (l) =>
      l.source === source && getSourceListIdentity(source, l.sourceListId || '') === identity
  )
}

export const handleCollectAlbum = async ({
  albumId,
  source,
  name,
  list,
}: {
  albumId: string | number
  source: LX.OnlineSource
  name: string
  list: LX.Music.MusicInfoOnline[]
}) => {
  if (!list.length) {
    toast(global.i18n.t('collect_failed'))
    return
  }

  const existing = findCollectedAlbum(albumId, source)
  if (existing) {
    const confirm = await confirmDialog({
      message: global.i18n.t('duplicate_list_tip', { name: existing.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
    })
    if (!confirm) return
    try {
      await overwriteListMusics(existing.id, list)
      toast(global.i18n.t('list_update_success', { name: existing.name }))
    } catch (err: unknown) {
      log.error(
        `LIBRARY album_update_failed listId=${existing.id} source=${source} id=${albumId} stage=overwrite reason=${err instanceof Error ? err.message : String(err)}`
      )
      toast(global.i18n.t('list_update_error', { name: existing.name }))
    }
    return
  }

  const newListId = `${source}_album_${albumId}`
  try {
    await createList({
      name,
      id: newListId,
      list: [],
      source,
      sourceListId: getAlbumSourceListId(albumId),
      origin: 'created',
    })
    await addListMusics(newListId, list, 'bottom')
    toast(global.i18n.t('collect_success'))
  } catch (err: unknown) {
    log.error(
      `LIBRARY album_collect_failed listId=${newListId} source=${source} id=${albumId} name="${name}" reason=${err instanceof Error ? err.message : String(err)}`
    )
    toast(global.i18n.t('collect_failed'))
  }
}
