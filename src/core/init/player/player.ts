import { addPlayedList, clearPlayedList } from '@/core/player/playedList'
import {
  extendRecommendStreamIfNeeded,
  hasRecommendStream,
  loadMoreRecommendStream,
} from '@/core/recommendStream'
import { pause, playNext, getTrackChangeStartedAt, clearTrackChangeStart } from '@/core/player/player'
import { setStatusText, setIsPlay } from '@/core/player/playStatus'
import { setStop, updateOptions } from '@/plugins/player'
import { delayUpdateMusicInfo } from '@/plugins/player/playList'
import playerState from '@/store/player/state'

export default async (setting: LX.AppSetting) => {
  const setPlayStatus = () => {
    setIsPlay(true)
    if (playerState.statusText === global.i18n.t('player__getting_url')) {
      setStatusText('')
    }
    const startedAt = getTrackChangeStartedAt()
    if (!startedAt) return
    clearTrackChangeStart()
    if (__DEV__) {
      console.log(
        `PLAYER_TRACE event=audible gap_ms=${Date.now() - startedAt} song_id=${playerState.musicInfo.id} song="${playerState.musicInfo.name}" mode=${setting['player.togglePlayMethod']}`
      )
    }
  }
  const setPauseStatus = () => {
    setIsPlay(false)
    if (global.lx.isPlayedStop) void pause()
  }

  const handleEnded = () => {
    if (global.lx.isPlayedStop) {
      setStatusText(global.i18n.t('player__end'))
      return
    }
    void extendRecommendStreamIfNeeded()
      .catch(() => false)
      .then(async (extended) => {
        void playNext(true)
        /*
          The early extension can be skipped at the end of the stream when its index check
          does not match, so retry here: while the current list is still the recommend
          stream, force one more batch (5 songs) and keep playing.
          loadMoreRecommendStream already dedupes and guards on `exhausted`, so it returns 0
          when nothing can be fetched instead of looping forever.
        */
        if (extended) return
        if (!hasRecommendStream()) return
        const added = await loadMoreRecommendStream().catch(() => 0)
        if (added > 0) void playNext(true)
      })
  }

  const setStopStatus = () => {
    setIsPlay(false)
    setStatusText('')
    void setStop()
  }

  const updatePic = () => {
    if (playerState.playMusicInfo.musicInfo && playerState.musicInfo.pic) {
      delayUpdateMusicInfo(playerState.musicInfo, playerState.lastLyric)
    }
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (keys.includes('player.togglePlayMethod')) {
      const newValue = settings['player.togglePlayMethod']
      if (playerState.playedList.length) clearPlayedList()
      const playMusicInfo = playerState.playMusicInfo
      if (newValue == 'random' && playMusicInfo.musicInfo && !playMusicInfo.isTempPlay)
        addPlayedList({ ...(playMusicInfo as LX.Player.PlayMusicInfo) })
    }
    if (keys.includes('desktopLyric.enable')) {
      void updateOptions(settings['desktopLyric.enable'] as boolean).then(() => {
        // Force notification rebuild after updating options icon
        if (playerState.playMusicInfo.musicInfo) {
          delayUpdateMusicInfo(playerState.musicInfo, playerState.lastLyric)
        }
      })
    }
  }

  global.app_event.on('play', setPlayStatus)
  global.app_event.on('pause', setPauseStatus)
  global.app_event.on('error', setPauseStatus)
  global.app_event.on('stop', setStopStatus)
  global.app_event.on('playerEnded', handleEnded)
  global.app_event.on('picUpdated', updatePic)
  global.state_event.on('configUpdated', handleConfigUpdated)
}
