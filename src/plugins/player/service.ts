import { AppState, DeviceEventEmitter, NativeModules } from 'react-native'
import TrackPlayer, { State as TPState, Event as TPEvent } from 'react-native-track-player'
import playerState from '@/store/player/state'
import { isTempId, isEmpty, isRestoreTrackId } from './utils'
import { exitApp } from '@/core/common'
import { getCurrentTrackId, syncTrackList } from './playList'
import { setMaxplayTime, setNowPlayTime } from '@/core/player/progress'
import { getPlayIntent, pause, play, playNext, playPrev } from '@/core/player/player'
import { showDesktopLyric, hideDesktopLyric } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import {
  cancelPlaybackInitialization,
  initializePlayback,
  invalidatePlaybackInitialization,
  markExternalPlaybackControl,
} from '@/core/init/playback'
import { playerLog } from '@/utils/log'
import { getAllKeys, removeDataMultiple } from '@/plugins/storage'
import { log } from '@/utils/log'
import { isWyCloudMusic } from '@/core/music/utils'

let isInitialized = false
let lastCloudPlayStartedId = ''
let pendingRemotePlayTimer: ReturnType<typeof setInterval> | null = null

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
    // [vivo-car-autoplay] 车机断连重连冷启动时媒体键可能先于本地播放列表恢复到达，
    // play() 在 playMusicInfo 为空时会直接返回，等待曲目就绪后再补播一次
    if (playerState.playMusicInfo.musicInfo != null) {
      play()
      return
    }
    if (pendingRemotePlayTimer != null) return
    const start = Date.now()
    pendingRemotePlayTimer = setInterval(() => {
      if (playerState.playMusicInfo.musicInfo != null) {
        if (pendingRemotePlayTimer != null) clearInterval(pendingRemotePlayTimer)
        pendingRemotePlayTimer = null
        play()
      } else if (Date.now() - start > 12000) {
        if (pendingRemotePlayTimer != null) clearInterval(pendingRemotePlayTimer)
        pendingRemotePlayTimer = null
      }
    }, 500)
  })

  TrackPlayer.addEventListener(TPEvent.RemotePause, () => {
    void pause()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteNext, () => {
    void playNext()
  })

  // SkipToPrevious -> Previous track (standard)
  TrackPlayer.addEventListener(TPEvent.RemotePrevious, () => {
    void playPrev()
  })

  // JumpBackward (Rewind slot) -> LRC toggle
  TrackPlayer.addEventListener(TPEvent.RemoteJumpBackward, () => {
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

  TrackPlayer.addEventListener(TPEvent.PlaybackError, async (err: any) => {
    // Leave play intent intact while the player refreshes the URL or tries another source.
    if (startup?.requestedPlayback && !startup.expired && !startup.recovering) {
      startup.recovering = true
      armControlTimeout(startup)
    }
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

    if (info.state === TPState.Playing && isTempId()) {
      // PlaybackTrackChanged reads the queue asynchronously; the first Playing event can win.
      // Use the actual track, not the previous placeholder, to publish play and metadata.
      const trackId = await getCurrentTrackId().catch(() => undefined)
      if (!trackId || isTempId(trackId)) return
      if ((await TrackPlayer.getState().catch(() => TPState.None)) !== TPState.Playing) return
      global.lx.playerTrackId = trackId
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
    // Restoring the paused card is not the end of a played track.
    if (info.track == null || isRestoreTrackId()) return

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

export const attachPlaybackService = async () => {
  await registerPlaybackService()
  if (!global.lx.playerStatus.isInitialized) return
  await syncTrackList().catch(() => {})
  const [trackId, state, position, duration] = await Promise.all([
    getCurrentTrackId().catch(() => undefined),
    TrackPlayer.getState().catch(() => TPState.None),
    TrackPlayer.getPosition().catch(() => 0),
    TrackPlayer.getDuration().catch(() => 0),
  ])
  if (trackId && !isTempId(trackId)) global.lx.playerTrackId = trackId
  if (!playerState.musicInfo.id) return
  if (Number.isFinite(duration) && duration > 0) setMaxplayTime(duration)
  if (Number.isFinite(position) && position > 0) setNowPlayTime(position)
  if (state === TPState.Playing && !global.lx.gettingUrlId && !isTempId()) {
    global.app_event.playerPlaying()
    global.app_event.play()
  }
}

type PlaybackCommand = 'play' | 'toggle' | 'pause' | 'stop' | 'next' | 'previous'

const native = NativeModules.TrackPlayerModule as {
  takePendingPlaybackCommands: () => Promise<PlaybackCommand[]>
  finishPlaybackControl: (keepService: boolean) => Promise<boolean>
}

let drainTask: Promise<void> | undefined
let wakeDrain: (() => void) | undefined
let notified = false

type PlaybackStartup = {
  timer?: ReturnType<typeof setTimeout>
  requestedPlayback: boolean
  initializing: boolean
  recovering: boolean
  expired: boolean
  expiration: Promise<void>
  expire: () => void
  cleanup?: Promise<void>
  finishing?: Promise<void>
}

let startup: PlaybackStartup | undefined

const finishControl = (keepService: boolean) => {
  const attempt = startup
  if (!attempt) return Promise.resolve()
  if (attempt.finishing) return attempt.finishing
  clearTimeout(attempt.timer)
  attempt.finishing = Promise.resolve().then(async () => {
    if (!keepService) {
      await updateWidget(
        playerState.musicInfo.name || '',
        playerState.musicInfo.singer || '',
        playerState.musicInfo.album || '',
        false,
        playerState.musicInfo.pic ?? undefined,
        playerState.progress.nowPlayTime,
        playerState.progress.maxPlayTime
      )
    }
    if (await native.finishPlaybackControl(keepService || AppState.currentState === 'active')) {
      invalidatePlaybackInitialization()
    }
  }).finally(() => {
    startup = undefined
  })
  wakeDrain?.()
  return attempt.finishing
}

const armControlTimeout = (attempt: PlaybackStartup) => {
  clearTimeout(attempt.timer)
  attempt.timer = setTimeout(() => {
    attempt.expired = true
    if (attempt.initializing) cancelPlaybackInitialization()
    // A timeout before dispatch must not pause playback started by somebody else.
    const stopped = attempt.requestedPlayback ? pause() : Promise.resolve()
    attempt.cleanup = stopped
      .catch((error: unknown) => playerLog.warn(String(error)))
      .then(() => finishControl(false))
      .catch((error: unknown) => playerLog.warn(String(error)))
    attempt.expire()
    wakeDrain?.()
  }, 30000)
}

const beginControl = () => {
  let expire!: () => void
  const expiration = new Promise<void>((resolve) => {
    expire = resolve
  })
  const attempt: PlaybackStartup = {
    requestedPlayback: false,
    initializing: false,
    recovering: false,
    expired: false,
    expiration,
    expire,
  }
  startup = attempt
  armControlTimeout(attempt)
  return attempt
}

const runPlaybackControls = async () => {
  try {
    for (;;) {
      const finishing = startup?.cleanup ?? startup?.finishing
      if (finishing) {
        await finishing.catch(() => {}) // The caller logs failures.
        continue
      }
      if (!notified) {
        if (!startup) return
        // RN stops driving ordinary JS timers when the last headless task returns.
        await new Promise<void>((resolve) => { wakeDrain = resolve })
        wakeDrain = undefined
        continue
      }
      notified = false
      try {
        const commands = await native.takePendingPlaybackCommands()
        if (!commands.length) continue
        markExternalPlaybackControl()
        const attempt = startup ?? beginControl()
        attempt.initializing = true
        await Promise.race([initializePlayback(), attempt.expiration])
        attempt.initializing = false
        if (attempt.expired) {
          await attempt.cleanup
          continue
        }
        if (!playerState.playMusicInfo.musicInfo) {
          await finishControl(false)
          continue
        }
        let alreadyPlaying = false
        for (const command of commands) {
          if (attempt.expired) break
          alreadyPlaying = false
          switch (command) {
            case 'play': {
              const state = await Promise.race([TrackPlayer.getState(), attempt.expiration])
              if (attempt.expired) break
              alreadyPlaying = state === TPState.Playing
              if (!alreadyPlaying && !(attempt.requestedPlayback && getPlayIntent())) {
                attempt.requestedPlayback = true
                play()
              }
              break
            }
            case 'toggle': {
              const state = await Promise.race([TrackPlayer.getState(), attempt.expiration])
              if (attempt.expired) break
              if (state === TPState.Playing || state === TPState.Buffering || getPlayIntent()) await pause()
              else {
                attempt.requestedPlayback = true
                play()
              }
              break
            }
            case 'pause':
            case 'stop':
              await pause()
              break
            case 'next':
              attempt.requestedPlayback = true
              await Promise.race([playNext(false, () => !attempt.expired), attempt.expiration])
              break
            case 'previous':
              attempt.requestedPlayback = true
              await Promise.race([playPrev(false, () => !attempt.expired), attempt.expiration])
              break
          }
        }
        if (attempt.expired) await attempt.cleanup
        else if (alreadyPlaying) await finishControl(true)
        else if (!getPlayIntent()) await finishControl(false)
      } catch (error) {
        playerLog.warn(`external_playback stage=initialization_failed reason=${String(error)}`)
        await finishControl(false).catch((cleanupError: unknown) => {
          playerLog.warn(`external_playback cleanup_failed reason=${String(cleanupError)}`)
        })
      }
    }
  } finally {
    drainTask = undefined
  }
}

const drainPlaybackControls = () => {
  notified = true
  wakeDrain?.()
  return drainTask ??= runPlaybackControls()
}

export default async (data?: { externalControl?: boolean }) => {
  if (data?.externalControl) markExternalPlaybackControl()
  if (!isInitialized) {
    await registerPlaybackService()
    DeviceEventEmitter.addListener('track-player-control', () => void drainPlaybackControls())
    TrackPlayer.addEventListener(TPEvent.PlaybackState, ({ state }) => {
      if (state === TPState.Playing && !startup?.expired) {
        void finishControl(true).catch((error: unknown) => playerLog.warn(String(error)))
      }
    })
  }
  await drainPlaybackControls()
}
