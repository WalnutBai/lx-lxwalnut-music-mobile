import { LIST_IDS } from '@/config/constant'
import { appendNextPlayBatch, resetRandomNextMusicInfo } from '@/core/player/player'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { toast } from '@/utils/tools'

const playLaterAnchor = new Map<string, number>()

export const addPlayLater = async (list: LX.Music.MusicInfo[], _listId: string | null = null) => {
  if (!list.length) return

  const playingListId = playerState.playInfo.playerListId
  const targetListId =
    playingListId && playingListId !== LIST_IDS.DOWNLOAD ? playingListId : LIST_IDS.TEMP
  const insertByPlayIndex = targetListId === playingListId

  let musics: LX.Music.MusicInfo[] = []
  try {
    await global.list_event.editListMusics(targetListId, current => {
      const existingIds = new Set(current.map((m) => m.id))
      musics = list.filter((m) => !existingIds.has(m.id))
      if (!musics.length) return

      const playIndex = playerState.playInfo.playerPlayIndex
      const anchor = playLaterAnchor.get(targetListId) ?? 0
      const insertAt = insertByPlayIndex
        ? Math.max(playIndex + 1, anchor > current.length ? 0 : anchor)
        : current.length
      const next = [...current]
      next.splice(insertAt, 0, ...musics)
      playLaterAnchor.set(targetListId, insertAt + musics.length)
      return next
    })
    if (!musics.length) {
      toast(global.i18n.t('added_to_play_later'))
      return
    }
    if (settingState.setting['player.togglePlayMethod'] === 'random') {
      resetRandomNextMusicInfo()
      appendNextPlayBatch(
        musics.map((musicInfo) => ({ musicInfo, listId: targetListId, isTempPlay: false }))
      )
    }
    toast(global.i18n.t('added_to_play_later'))
  } catch {
    playLaterAnchor.delete(targetListId)
    toast(global.i18n.t('op_failed'))
  }
}
