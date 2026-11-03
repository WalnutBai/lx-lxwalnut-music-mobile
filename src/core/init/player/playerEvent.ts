import { retrySameSourceUrl, getPlayIntent } from '@/core/player/player'
import { executeFailureStrategy } from '@/core/player/playerErrorHandler'
import { setStatusText } from '@/core/player/playStatus'
import { getPosition, isEmpty, setStop, setResource } from '@/plugins/player'
import { getCurrentTrack } from '@/plugins/player/playList'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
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
    if (global.lx.isPlayedStop) return
    if (!getPlayIntent()) {
      console.log('[播放] 无播放意图（暂停态下的 seek / 缓冲），不启动加载超时、不显示加载文案')
      return
    }
    startLoadingTimeout()
    setStatusText(global.i18n.t('player__loading'))
  }

  const handlePlaying = () => {
    setStatusText('')
    clearLoadingTimeout()
    // 真正播放出声 = 连续失败计数归零（防刷屏保护见 core/player/failureGuard.ts）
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
              setResource(musicInfo, url, playerState.progress.nowPlayTime)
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
            setResource(result.musicInfo, result.url, playerState.progress.nowPlayTime)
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
