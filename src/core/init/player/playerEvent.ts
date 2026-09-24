import { playNext, retrySameSourceUrl, getPlayIntent } from '@/core/player/player'
import { diagLog } from '@/utils/jankMonitor'
import { executeFailureStrategy } from '@/core/player/playerErrorHandler'
import { setStatusText } from '@/core/player/playStatus'
import { getPosition, isEmpty, setStop, setResource } from '@/plugins/player'
import { getCurrentTrack } from '@/plugins/player/playList'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import { setNowPlayTime } from '@/core/player/progress'
import { updateScrobbleInfo } from '@/core/player/scrobble'
import playerAction from '@/store/player/action'

export default () => {
  // 本歌是否已触发过同源重取（重取本身由 player.ts 的 retrySameSourceUrl 统一实现）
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

  // 同源重取的兜底超时由 player.ts 的 retrySameSourceUrl 统一管理，此处不再维护
  const clearDelayNextTimeout = () => {
    if (!delayNextTimeout) return
    BackgroundTimer.clearTimeout(delayNextTimeout)
    delayNextTimeout = null
  }

  /*
    「音频加载中…」与 25s 加载失败计时的唯一入口。
    ⚠️ `playerLoadstart` 来自 `TPState.Connecting`，而 `ExoPlayback.getState()` 对
    `STATE_BUFFERING && !playWhenReady` 返回的正是 STATE_CONNECTING —— 也就是说
    **暂停态下的 seek（拖进度条）同样会走到这里**（播放器在缓冲目标位置，但没有播放意图）。
    那种情况不是「正在加载播放」，必须放行：否则 25s 后计到点会走 handleError →
    失败策略 → setResource → `TrackPlayer.play()`（`playList.ts` 的 handlePlayMusic
    硬编码播放），用户看到的就是「暂停时拖进度条，约半分钟后突然自动播放」。
    判据用 `getPlayIntent()`（在 `core/player/player.ts` 里只在
    play/setMusicUrl/pause/stop 这几个用户动作边界改写），**不能**用 `playerState.isPlay`
    —— 正常切歌时 handlePlay 会先 `app_event.pause()`，那一刻 isPlay 也是 false。
  */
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
    /*
      没有播放意图时一律不跑恢复链：恢复链的每一条出口最终都是
      `setResource()` → `handlePlayMusic()` → `TrackPlayer.play()`，等于替用户按下播放。
      暂停态下的 seek 会让播放器重新缓冲目标位置，这件事本身可能失败（原生 PlaybackError
      或上面的加载超时），但失败不该演变成「自动播放」。等用户真正点播放时，
      play() 会重新置位播放意图，失败处理照常生效。
    */
    if (!getPlayIntent()) return

    // 播放失败 → 同源重取（与「取 URL 失败」共用 player.ts 的唯一实现，本歌只触发一次）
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
            // 重取是异步的（最长 2×5s），期间可能已换歌：与 setMusicUrl 同口径再校验一次，
            // 避免把上一首的 URL 提交到新歌上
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
    diagLog('PLAYER_CHAIN', 'musicToggled handler enter')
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
