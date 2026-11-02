import playerActions from '@/store/player/action'

export const addPlayedList = (playMusicInfo: LX.Player.PlayMusicInfo) => {
  playerActions.addPlayedList(playMusicInfo)
}
export const removePlayedList = (index: number) => {
  playerActions.removePlayedList(index)
}
export const clearPlayedList = () => {
  playerActions.clearPlayedList()
}
