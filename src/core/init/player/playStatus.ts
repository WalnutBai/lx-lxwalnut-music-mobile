import { updateMetaData } from '@/plugins/player'
import playerState from '@/store/player/state'

export default () => {
  let playing = false
  let lastMusicId: LX.Player.MusicInfo['id'] = null

  const publish = (force = false) => {
    if (!playerState.playMusicInfo.musicInfo) return
    void updateMetaData(playerState.musicInfo, playerState.isPlay, playerState.lastLyric, force)
  }

  const handlePlay = () => {
    const musicId = playerState.musicInfo.id
    const changed = musicId !== lastMusicId
    if (playing && !changed) return
    playing = true
    lastMusicId = musicId
    publish(changed)
  }

  const handlePause = () => {
    if (!playing) return
    playing = false
    publish()
  }

  global.app_event.on('play', handlePlay)
  global.app_event.on('pause', handlePause)
  global.app_event.on('stop', handlePause)

  return async () => publish()
}
