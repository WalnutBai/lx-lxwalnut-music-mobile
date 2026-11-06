import { getPlayInfo } from '@/utils/data'
import { getListMusics } from '@/core/list'
import { playList, play } from '@/core/player/player'
import { setPlaySourceListId } from '@/core/player/playInfo'
import { LIST_IDS } from '@/config/constant.ts'
import listAction from '@/store/list/action'
import { bootLog } from '@/utils/bootLog'

export default async (setting: LX.AppSetting) => {
  bootLog('Play info restore start.')
  const info = await getPlayInfo()
  bootLog(`Play info loaded. listId=${info?.listId ?? 'none'} index=${info?.index ?? -1}`)
  global.lx.restorePlayInfo = null
  if (!info?.listId || info.index < 0) return

  if (info.listId === LIST_IDS.TEMP && info.tempMeta) {
    listAction.setTempListMeta(info.tempMeta)
  }
  const list = await getListMusics(info.listId)
  bootLog(`Play list loaded. count=${list.length}`)
  if (!list[info.index]) return
  global.lx.restorePlayInfo = info

  // Only restore the "picked from" playlist when it still describes the restored song.
  if (info.sourceListId && (!info.musicId || info.musicId === list[info.index].id)) {
    setPlaySourceListId(info.sourceListId)
    bootLog(`Locate source list restored. source=${info.sourceListId}`)
  }

  await playList(info.listId, info.index)
  bootLog('Play list restored to player.')

  if (setting['player.startupAutoPlay']) setTimeout(play)
}
