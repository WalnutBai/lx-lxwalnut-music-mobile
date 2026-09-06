import { overwriteListMusics } from '@/core/list'
import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'
import { playNext } from './player'
import { LIST_IDS } from '@/config/constant'

const getTempMusicList = () =>
  playerState.tempPlayList.map(({ musicInfo }) =>
    'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  )

/**
 * 添加歌曲到稍后播放列表。
 * 播放器队列和播放列表必须同步：前者负责下一首播放，后者负责列表页展示。
 */
export const addTempPlayList = (list: LX.Player.TempPlayListItem[]) => {
  playerActions.addTempPlayList(list)
  void overwriteListMusics(LIST_IDS.TEMP, getTempMusicList())
  if (!playerState.playMusicInfo.musicInfo) void playNext()
}

/** 从稍后播放列表移除歌曲。 */
export const removeTempPlayList = (index: number) => {
  playerActions.removeTempPlayList(index)
  void overwriteListMusics(
    LIST_IDS.TEMP,
    playerState.tempPlayList.map(({ musicInfo }) =>
      'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
    )
  )
}

/** 清空稍后播放列表。 */
export const clearTempPlayeList = () => {
  playerActions.clearTempPlayeList()
  void overwriteListMusics(LIST_IDS.TEMP, [])
}
