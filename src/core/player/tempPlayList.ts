import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'
import { playNext } from './player'

/**
 * 添加歌曲到稍后播放队列。
 * 临时整表由 core/list 的 setTempList 独立管理。
 */
export const addTempPlayList = (list: LX.Player.TempPlayListItem[]) => {
  playerActions.addTempPlayList(list)
  if (!playerState.playMusicInfo.musicInfo) void playNext()
}

/** 从稍后播放列表移除歌曲。 */
export const removeTempPlayList = (index: number) => {
  playerActions.removeTempPlayList(index)
}

/** 清空稍后播放列表。 */
export const clearTempPlayeList = () => {
  playerActions.clearTempPlayeList()
}
