import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'
import { playNext } from './player'

export const addTempPlayList = (list: LX.Player.TempPlayListItem[]) => {
  playerActions.addTempPlayList(list)
  if (!playerState.playMusicInfo.musicInfo) void playNext()
}

export const removeTempPlayList = (index: number) => {
  playerActions.removeTempPlayList(index)
}

export const clearTempPlayeList = () => {
  playerActions.clearTempPlayeList()
}
