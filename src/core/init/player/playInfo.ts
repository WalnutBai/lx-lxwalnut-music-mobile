import { getPlayInfo } from '@/utils/data'
import { getListMusics } from '@/core/list'
import { playList } from '@/core/player/player'
import { setPlaySourceListId } from '@/core/player/playInfo'
import { LIST_IDS } from '@/config/constant.ts'
import listAction from '@/store/list/action'
import { bootLog } from '@/utils/bootLog'
import { resolveSavedTrackIndex } from './resumePolicy'

export default async (isCurrent: () => boolean) => {
  bootLog('Play info restore start.')
  const info = await getPlayInfo()
  if (!isCurrent()) return false
  bootLog(`Play info loaded. listId=${info?.listId ?? 'none'} index=${info?.index ?? -1}`)
  global.lx.restorePlayInfo = null
  if (!info?.listId) return false

  if (info.listId === LIST_IDS.TEMP && info.tempMeta) {
    listAction.setTempListMeta(info.tempMeta)
  }
  const list = await getListMusics(info.listId, isCurrent)
  if (!isCurrent()) return false
  bootLog(`Play list loaded. count=${list.length}`)
  const index = resolveSavedTrackIndex(list, info)
  if (index < 0) return false
  global.lx.restorePlayInfo = { ...info, index }

  // Only restore the "picked from" playlist when it still describes the restored song.
  if (info.sourceListId && (!info.musicId || info.musicId === list[index].id)) {
    setPlaySourceListId(info.sourceListId)
    bootLog(`Locate source list restored. source=${info.sourceListId}`)
  }

  await playList(info.listId, index, isCurrent)
  if (!isCurrent()) return false
  bootLog('Play list restored to player.')

  return true
}
