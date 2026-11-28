import { LIST_IDS } from '@/config/constant'
import { overwriteListMusics } from '@/core/list'
import { appendNextPlayBatch, resetRandomNextMusicInfo } from '@/core/player/player'
import { addTempPlayList } from '@/core/player/tempPlayList'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { getListMusicSync } from '@/utils/listManage'
import { toast } from '@/utils/tools'

const playLaterAnchor = new Map<string, number>()

/**
 * Single entry for "play later" across every surface: the songs are appended to the tail of
 * the pending block of the active queue, so repeated requests keep their order. Random mode
 * ignores queue positions, so the same songs are also queued for the next-play batch.
 */
export const addPlayLater = (list: LX.Music.MusicInfo[], listId: string | null = null) => {
  if (!list.length) return

  const queueFallback = () => {
    addTempPlayList(list.map((musicInfo) => ({ listId, musicInfo })))
    toast(global.i18n.t('added_to_play_later'))
  }

  const playerListId = playerState.playInfo.playerListId
  const current = playerListId ? (getListMusicSync(playerListId) as LX.Music.MusicInfo[]) : []
  if (!playerListId || playerListId === LIST_IDS.DOWNLOAD || !current.length) {
    queueFallback()
    return
  }

  const existingIds = new Set(current.map((m) => m.id))
  const musics = list.filter((m) => !existingIds.has(m.id))
  if (!musics.length) {
    toast(global.i18n.t('added_to_play_later'))
    return
  }

  const playIndex = playerState.playInfo.playerPlayIndex
  const anchor = playLaterAnchor.get(playerListId) ?? 0
  const insertAt = Math.max(playIndex + 1, anchor > current.length ? 0 : anchor)
  const next = [...current]
  next.splice(insertAt, 0, ...musics)
  playLaterAnchor.set(playerListId, insertAt + musics.length)

  void overwriteListMusics(playerListId, next)
    .then(() => {
      if (settingState.setting['player.togglePlayMethod'] === 'random') {
        resetRandomNextMusicInfo()
        appendNextPlayBatch(
          musics.map((musicInfo) => ({ musicInfo, listId: playerListId, isTempPlay: false }))
        )
      }
      toast(global.i18n.t('added_to_play_later'))
    })
    .catch(() => {
      playLaterAnchor.delete(playerListId)
      queueFallback()
    })
}
