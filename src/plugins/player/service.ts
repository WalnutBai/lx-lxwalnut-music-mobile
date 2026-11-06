import { AppState } from 'react-native'
import TrackPlayer, { State as TPState, Event as TPEvent } from 'react-native-track-player'
import playerState from '@/store/player/state'
import { isTempId, isEmpty } from './utils'
import { exitApp } from '@/core/common'
import { getCurrentTrackId } from './playList'
import { pause, play, playNext, playPrev } from '@/core/player/player'
import { showDesktopLyric, hideDesktopLyric } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { onWidgetPlayPause, onWidgetPrev, onWidgetNext } from '@/utils/nativeModules/musicWidget'
import { playerLog } from '@/utils/playerLog'
import { getAllKeys, removeDataMultiple } from '@/plugins/storage'
import { log } from '@/utils/log'
import { isWyCloudMusic } from '@/core/music/utils'

let isInitialized = false
let lastCloudPlayStartedId = ''

const handleExitApp = async (reason: string) => {
  global.lx.isPlayedStop = false
  exitApp(reason)
}

const registerPlaybackService = async () => {
  if (isInitialized) return

  if (global.lx.isEnableLog) console.log('reg services...')

  let stateOscillation: {
    lastState: number
    count: number
    firstOscillationPos: number
    lastCheckTime: number
    recoveryAttempt: number
  } | null = null
  TrackPlayer.addEventListener(TPEvent.RemotePlay, () => {
    // console.log('remote-play')
    play()
  })

  TrackPlayer.addEventListener(TPEvent.RemotePause, () => {
    // console.log('remote-pause')
    void pause()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteNext, () => {
    // console.log('remote-next')
    void playNext()
  })

  // SkipToPrevious -> Previous track (standard)
  TrackPlayer.addEventListener(TPEvent.RemotePrevious, () => {
    // console.log('remote-previous -> prev track')
    void playPrev()
  })

  // JumpBackward (Rewind slot) -> LRC toggle
  TrackPlayer.addEventListener(TPEvent.RemoteJumpBackward, () => {
    // console.log('remote-jump-backward -> toggle lyric')
    const isEnable = !settingState.setting['desktopLyric.enable']
    if (isEnable) {
      void showDesktopLyric()
        .then(() => {
          updateSetting({ 'desktopLyric.enable': true })
        })
        .catch(() => {})
    } else {
      void hideDesktopLyric().then(() => {
        updateSetting({ 'desktopLyric.enable': false })
      })
    }
  })

  TrackPlayer.addEventListener(TPEvent.RemoteStop, () => {
    void (async () => {
      const position = await TrackPlayer.getPosition().catch(() => -1)
      const playState = await TrackPlayer.getState().catch(() => -1)
      console.log(
        `[PLAYER][remote_stop] notification_cancelled (swiped or system cleaned) action=pause_only app_not_exit | appState=${AppState.currentState} playState=${playState} pos=${position}`
      )
      log.warn(
        `PLAYER remote_stop_ignored reason=cancelled action=pause_only appState=${AppState.currentState} playState=${playState} position=${position}`
      )
    })()
    void pause()
  })

  // Widget button handlers
  onWidgetPlayPause(() => {
    void TrackPlayer.getState().then((state) => {
      if (state === TPState.Playing) {
        void pause()
      } else {
        play()
      }
    })
  })
  onWidgetPrev(() => {
    void playPrev()
  })
  onWidgetNext(() => {
    void playNext()
  })

  TrackPlayer.addEventListener(TPEvent.PlaybackError, async (err: any) => {
    console.log(`[PlaybackError] msg=${err?.message} code=${err?.code}`)
    playerLog.error(
      `playback_failed musicId=${playerState.playMusicInfo.musicInfo?.id ?? 'unknown'} stage=playback reason=${err?.message || err?.code || 'unknown'}`
    )

    const errorInfo = playerState.playMusicInfo.musicInfo as any
    if (errorInfo && isWyCloudMusic(errorInfo)) {
      const msg = `WY_CLOUD event=native_playback_failed song="${errorInfo.name}" id=${errorInfo.id} reason=${
        err?.message || err?.code || 'unknown'
      }`
      console.log(msg)
      log.error(msg)
    }

    try {
      const currentMusicInfo = playerState.playMusicInfo.musicInfo
      if (!currentMusicInfo) return

      const allKeys = await getAllKeys()
      const prefix = '@music_url__'
      const cacheKeys = allKeys.filter((key) => key.startsWith(prefix + currentMusicInfo.id))
      if (cacheKeys.length > 0) {
        await removeDataMultiple(cacheKeys)
      }
    } catch (e) {
      playerLog.warn(
        `cache_clear_failed stage=playback_error_cleanup reason=${e instanceof Error ? e.message : String(e ?? 'unknown')} action=skip`
      )
    }

    global.app_event.error()
    global.app_event.playerError()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteSeek, async ({ position }) => {
    global.app_event.setProgress(position as number)
  })

  TrackPlayer.addEventListener(TPEvent.PlaybackState, async (info) => {
    const pos = await TrackPlayer.getPosition().catch(() => -1)
    const dur = await TrackPlayer.getDuration().catch(() => -1)
    const buffered = await TrackPlayer.getBufferedPosition().catch(() => -1)
    const stateNames: Record<number, string> = {
      0: 'None',
      1: 'Ready',
      2: 'Paused',
      3: 'Playing',
      4: 'Stopped',
      5: 'Connecting',
      6: 'Buffering',
    }
    const stateName = stateNames[info.state] || String(info.state)

    console.log(
      `[Player] ${stateName} | pos:${pos.toFixed(1)}s/${dur.toFixed(1)}s | buf:${buffered.toFixed(1)}s | gettingUrlId:${!!global.lx.gettingUrlId} | tempId:${isTempId()}`
    )

    if (info.state === TPState.Playing) {
      const playingInfo = playerState.playMusicInfo.musicInfo as any
      if (playingInfo && isWyCloudMusic(playingInfo) && lastCloudPlayStartedId !== playingInfo.id) {
        lastCloudPlayStartedId = playingInfo.id
        const msg = `WY_CLOUD event=play_started song="${playingInfo.name}" id=${playingInfo.id} pos=${pos.toFixed(
          1
        )}s dur=${dur.toFixed(1)}s`
        console.log(msg)
        log.info(msg)
      }
    }

    if (!stateOscillation)
      stateOscillation = {
        lastState: -1,
        count: 0,
        firstOscillationPos: 0,
        lastCheckTime: 0,
        recoveryAttempt: 0,
      }
    const now = Date.now()

    if (info.state === TPState.Buffering || info.state === TPState.Playing) {
      if (stateOscillation.lastState !== -1 && stateOscillation.lastState !== info.state) {
        if (now - stateOscillation.lastCheckTime < 500) {
          stateOscillation.count++
          if (stateOscillation.count === 1) {
            stateOscillation.firstOscillationPos = pos
          }
          console.log(
            `PLAYER event=state_oscillation count=${stateOscillation.count} position=${pos.toFixed(1)}s buffered=${buffered.toFixed(1)}s`
          )

          if (stateOscillation.count >= 5) {
            stateOscillation.recoveryAttempt++

            /*
              Escalation starts with an observe-only step: a single network hiccup can flip
              Buffering/Playing a few times, and pausing the player on the first hit cuts the
              sound for the user with no benefit. Only a pattern that survives 5 flips and
              repeats gets touched.
            */
            if (stateOscillation.recoveryAttempt === 1) {
              console.log('PLAYER event=recover step=1 result=skipped action=observe_only')
            } else if (stateOscillation.recoveryAttempt === 2) {
              await TrackPlayer.pause().catch(() => {})
              await new Promise((r) => setTimeout(r, 200))
              await TrackPlayer.play().catch(() => {})
              console.log('PLAYER event=recover step=2 result=done action=pause_play')
            } else if (stateOscillation.recoveryAttempt === 3) {
              const seekTarget = Math.min(pos + 0.1, dur)
              console.log(
                `PLAYER event=recover step=3 action=seek target=${seekTarget.toFixed(1)}s`
              )
              await TrackPlayer.seekTo(seekTarget).catch(() => {})
            } else if (stateOscillation.recoveryAttempt === 4) {
              const seekTarget = Math.min(pos + 1, dur)
              console.log(
                `PLAYER event=recover step=4 action=seek target=${seekTarget.toFixed(1)}s`
              )
              await TrackPlayer.seekTo(seekTarget).catch(() => {})
            } else {
              const { getCurrentTrack } = await import('./playList')
              const track = await getCurrentTrack().catch(() => null)
              if (track?.url) {
                const { setStop: stop, setResource: resource } = await import('./utils')
                await stop().catch(() => {})
                await new Promise((r) => setTimeout(r, 300))
                const musicInfo = playerState.playMusicInfo.musicInfo
                if (musicInfo) {
                  resource(musicInfo, track.url, pos)
                }
                console.log('PLAYER event=recover step=5 result=done')
              } else {
                console.log(
                  'PLAYER event=recover step=5 result=failed reason=track_info_unavailable'
                )
              }
              stateOscillation.recoveryAttempt = 0
            }
            stateOscillation.count = 0
            stateOscillation.lastState = info.state
            stateOscillation.lastCheckTime = now
            return
          }
        } else {
          stateOscillation.count = 0
          stateOscillation.firstOscillationPos = pos
          stateOscillation.recoveryAttempt = 0
        }
      }
      stateOscillation.lastState = info.state
      stateOscillation.lastCheckTime = now
    }

    if (global.lx.gettingUrlId || isTempId()) return

    switch (info.state) {
      case TPState.None:
        break
      case TPState.Ready:
        global.app_event.playerPause()
        global.app_event.pause()
        break
      case TPState.Stopped:
        global.app_event.playerPause()
        global.app_event.pause()
        break
      case TPState.Paused:
        global.app_event.playerPause()
        global.app_event.pause()
        break
      case TPState.Playing:
        global.app_event.playerPlaying()
        global.app_event.play()
        break
      case TPState.Buffering:
        global.app_event.pause()
        global.app_event.playerWaiting()
        break
      case TPState.Connecting:
        global.app_event.playerLoadstart()
        break
      default:
        break
    }
  })
  TrackPlayer.addEventListener(TPEvent.PlaybackTrackChanged, async (info) => {
    global.lx.playerTrackId = await getCurrentTrackId()
    if (info.track == null) return

    if (isEmpty()) {
      await TrackPlayer.pause()
      /*
        Sleep-timer "exit after this song" has exactly one exit point: the queue reaching
        the silent placeholder track, which means the song really finished. A blanket check
        on every playback-state or track-change event would quit on an unrelated pause,
        buffer flip or error-driven skip instead of waiting for the end.
      */
      if (global.lx.isPlayedStop) return handleExitApp('Timeout Exit')
      global.app_event.playerPause()
      global.app_event.pause()
      if (global.lx.playerError) {
        global.lx.playerError = false
      } else {
        global.app_event.playerEnded()
      }
      global.app_event.playerEmptied()
    }
  })
  isInitialized = true
}

export default () => {
  if (global.lx.playerStatus.isRegisteredService) return
  if (global.lx.isEnableLog) console.log('handle registerPlaybackService...')
  TrackPlayer.registerPlaybackService(() => registerPlaybackService)
  global.lx.playerStatus.isRegisteredService = true
}
