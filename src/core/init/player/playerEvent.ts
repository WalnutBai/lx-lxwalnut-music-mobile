import { retrySameSourceUrl, getPlayIntent } from '@/core/player/player'
import { executeFailureStrategy } from '@/core/player/playerErrorHandler'
import { setStatusText } from '@/core/player/playStatus'
import { getPosition, isEmpty, setStop, setResource } from '@/plugins/player'
import { getCurrentTrack } from '@/plugins/player/playList'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import { extendStreamOnPlayingLastSong } from '@/core/recommendStream'
import { setNowPlayTime } from '@/core/player/progress'
import { updateScrobbleInfo } from '@/core/player/scrobble'
import { resetFailedSkipCount } from '@/core/player/failureGuard'
import playerAction from '@/store/player/action'

export default () => {
  let retryNum = 0
  let strategyRetryCount = 0
  let strategyStartIndex = 0
  let loadingTimeout: number | null = null
  let delayNextTimeout: number | null = null
  let triedUrls: Set<string> | null = null

  const startLoadingTimeout = () => {
    clearLoadingTimeout()
    loadingTimeout = BackgroundTimer.setTimeout(() => {
      if (global.lx.isPlayedStop) return
      void handleError()
    }, 25000)
  }

  const clearLoadingTimeout = () => {
    if (!loadingTimeout) return
    BackgroundTimer.clearTimeout(loadingTimeout)
    loadingTimeout = null
  }

  const clearDelayNextTimeout = () => {
    if (!delayNextTimeout) return
    BackgroundTimer.clearTimeout(delayNextTimeout)
    delayNextTimeout = null
  }

  const handleLoadstart = () => {
    /*
      Augment the recommend stream as soon as its last song starts loading, which is the
      behaviour the user asked for. Hooking `playerLoadstart` is what makes it reliable:
      that event fires on every song start, while waiting for "playback ended" misses the
      timing of automatic switches.
    */
    void extendStreamOnPlayingLastSong().catch(() => false)
    if (global.lx.isPlayedStop) return
    if (!getPlayIntent()) {
      console.log('[PLAYER][play] no_play_intent reason=paused_seek_or_buffering action=skip')
      return
    }
    startLoadingTimeout()
    setStatusText(global.i18n.t('player__loading'))
  }

  const handlePlaying = () => {
    /*
      `playerLoadstart` can fire before the playback state has refreshed, automatic track
      switches being the obvious case, so check once more when sound actually starts.
      Two timings that both fire is deliberate belt-and-braces, not a duplicate call.
    */
    void extendStreamOnPlayingLastSong().catch(() => false)
    setStatusText('')
    clearLoadingTimeout()

    resetFailedSkipCount()
  }

  const handleEmpied = () => {
    clearDelayNextTimeout()
  }

  const handleWating = () => {
    setStatusText(global.i18n.t('player__buffering'))
  }

  const handleError = () => {
    if (!playerState.musicInfo.id) return
    clearLoadingTimeout()
    if (global.lx.isPlayedStop) return
    if (!getPlayIntent()) return

    if (playerState.playMusicInfo.musicInfo && retryNum === 0) {
      const musicInfo = playerState.playMusicInfo.musicInfo
      retryNum++
      void getPosition()
        .then((position) => {
          if (position) setNowPlayTime(position)
        })
        .finally(() => {
          if (playerState.playMusicInfo.musicInfo !== musicInfo) return
          void retrySameSourceUrl(musicInfo, playerState.playQuality, musicInfo.id).then((url) => {
            if (playerState.playMusicInfo.musicInfo?.id !== musicInfo.id) return
            if (url) {
              setResource(musicInfo, url, playerState.progress.nowPlayTime, getPlayIntent)
              return
            }
            handleError()
          })
        })
      return
    }

    const currentMusicInfo = playerState.playMusicInfo.musicInfo
    if (currentMusicInfo && strategyRetryCount < 3) {
      setStatusText('进行播放失败策略')
      strategyRetryCount++
      if (!triedUrls) triedUrls = new Set()
      void getCurrentTrack()
        .then((track: any) => {
          if (track?.url) triedUrls!.add(track.url)
          return executeFailureStrategy(
            currentMusicInfo,
            true,
            new Error('Playback failed'),
            triedUrls,
            strategyStartIndex
          )
        })
        .then((result) => {
          if (result) {
            strategyStartIndex = result.index + 1
            playerAction.setActualSource(result.actualSource)
            setResource(result.musicInfo, result.url, playerState.progress.nowPlayTime, getPlayIntent)
          } else {
            triedUrls = null
            strategyStartIndex = 0
            global.lx.playerError = true
            if (!isEmpty()) void setStop()
            setStatusText(global.i18n.t('player__error'))
          }
        })
        .catch(() => {
          triedUrls = null
          strategyStartIndex = 0
          global.lx.playerError = true
          if (!isEmpty()) void setStop()
          setStatusText(global.i18n.t('player__error'))
        })
      return
    }

    global.lx.playerError = true
    if (!isEmpty()) void setStop()
    setStatusText(global.i18n.t('player__error'))
  }

  const handleSetPlayInfo = () => {
    retryNum = 0
    strategyRetryCount = 0
    strategyStartIndex = 0
    triedUrls = null
    clearDelayNextTimeout()
    updateScrobbleInfo()
  }

  global.app_event.on('playerLoadstart', handleLoadstart)
  global.app_event.on('playerPlaying', handlePlaying)
  global.app_event.on('playerWaiting', handleWating)
  global.app_event.on('playerEmptied', handleEmpied)
  global.app_event.on('playerError', handleError)
  global.app_event.on('musicToggled', handleSetPlayInfo)
}
