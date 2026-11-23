import { addPlayedList, clearPlayedList } from '@/core/player/playedList'
import {
  extendRecommendStreamIfNeeded,
  isRecommendStreamNearEnd,
  loadMoreRecommendStream,
} from '@/core/recommendStream'
import {
  pause,
  playNext,
  getTrackChangeStartedAt,
  clearTrackChangeStart,
} from '@/core/player/player'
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
        /*
          Advance exactly one song here. The previous version called `playNext`
          unconditionally and then a second time once the top-up succeeded, so a queue
          that had already been extended by `playerLoadstart`
          (`extendStreamOnPlayingLastSong` triggers on the second-to-last song) skipped
          one track on every song end - 2026-11-09 report: after the 5th card song the
          7th played.
        */
        if (extended || !isRecommendStreamNearEnd()) {
          void playNext(true)
          return
        }
        /*
          Truly at the end of the stream: top up before advancing, otherwise `playNext`
          has nothing past the last track. `loadMoreRecommendStream` dedupes and guards
          on `exhausted`, so it returns 0 rather than looping forever.
        */
        await loadMoreRecommendStream().catch(() => 0)
        void playNext(true)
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
