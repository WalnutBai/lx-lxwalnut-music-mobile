import { updateListMusics } from '@/core/list'
import { setMaxplayTime, setNowPlayTime } from '@/core/player/progress'
import { setCurrentTime, getDuration, getPosition } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import { savePlayInfo } from '@/utils/data'
import { throttleBackgroundTimer } from '@/utils/tools'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { onScreenStateChange } from '@/utils/nativeModules/utils'
import { AppState } from 'react-native'
import { updateScrobblePlayTime, updateScrobbleTotalTime } from '@/core/player/scrobble'
import { LIST_IDS } from '@/config/constant.ts'
import listState from '@/store/list/state'
import { syncLyricClock, stopLyricClock } from '@/core/player/lyricClock'
import { addPlayHistory } from '@/core/player/playHistory'

const HISTORY_MIN_PLAY_TIME = 5

let historySnapshot: {
  musicInfo: LX.Music.MusicInfo
  listId: string | null
  playTime: number
  maxTime: number
} | null = null

const snapshotPlayHistory = (position: number) => {
  const raw = playerState.playMusicInfo.musicInfo
  if (!raw) return
  const musicInfo = 'progress' in raw ? raw.metadata.musicInfo : raw
  if ('progress' in musicInfo) return
  const listId = playerState.playMusicInfo.listId
  historySnapshot = {
    musicInfo,
    listId: listId === LIST_IDS.TEMP ? listState.tempListMeta.id : listId,
    playTime: position,
    maxTime: playerState.progress.maxPlayTime,
  }
}

const flushPlayHistory = () => {
  const snapshot = historySnapshot
  historySnapshot = null
  if (!snapshot || snapshot.playTime < HISTORY_MIN_PLAY_TIME) return
  void addPlayHistory({
    musicInfo: snapshot.musicInfo,
    playTime: Math.floor(snapshot.playTime),
    maxTime: Math.floor(snapshot.maxTime || 0),
    listId: snapshot.listId,
  })
}

const currentMusicId = () => {
  const raw = playerState.playMusicInfo.musicInfo
  if (!raw) return null
  return 'progress' in raw ? raw.metadata.musicInfo.id : raw.id
}

const delaySavePlayInfo = throttleBackgroundTimer(() => {
  const listIdToSave = playerState.playMusicInfo.listId
  const playInfoToSave: LX.Player.SavedPlayInfo = {
    time: playerState.progress.nowPlayTime,
    maxTime: playerState.progress.maxPlayTime,
    listId: listIdToSave!,
    index: playerState.playInfo.playIndex,
    sourceListId: playerState.playMusicInfo.sourceListId ?? null,
    musicId: currentMusicId(),
  }

  if (listIdToSave === LIST_IDS.TEMP) {
    playInfoToSave.tempMeta = listState.tempListMeta
  }

  void savePlayInfo(playInfoToSave)
}, 2000)

export default () => {
  let updateTimeout: number | null = null
  let isScreenOn = true

  const getCurrentTime = () => {
    let id = playerState.musicInfo.id
    void getPosition().then((position) => {
      if (!position || id != playerState.musicInfo.id) return
      setNowPlayTime(position)
      snapshotPlayHistory(position)
      updateScrobblePlayTime(position)

      syncLyricClock(
        position * 1000,
        playerState.isPlay,
        settingState.setting['player.playbackRate'] || 1
      )

      if (!playerState.isPlay) return
      if (!playerState.playMusicInfo.isTempPlay && isScreenOn) {
        delaySavePlayInfo()
      }
    })
  }

  const getMaxTime = async () => {
    const duration = await getDuration()
    setMaxplayTime(duration)
    updateScrobbleTotalTime(duration)

    if (
      playerState.playMusicInfo.musicInfo &&
      'source' in playerState.playMusicInfo.musicInfo &&
      !playerState.playMusicInfo.musicInfo.interval
    ) {
      if (playerState.playMusicInfo.listId) {
        void updateListMusics([
          {
            id: playerState.playMusicInfo.listId,
            musicInfo: {
              ...playerState.playMusicInfo.musicInfo,
              interval: formatPlayTime2(playerState.progress.maxPlayTime),
            },
          },
        ])
      }
    }
  }

  const clearUpdateTimeout = () => {
    if (!updateTimeout) return
    BackgroundTimer.clearInterval(updateTimeout)
    updateTimeout = null
  }

  const startUpdateTimeout = () => {
    if (!isScreenOn) return
    clearUpdateTimeout()
    updateTimeout = BackgroundTimer.setInterval(() => {
      getCurrentTime()
    }, 200 / settingState.setting['player.playbackRate'])
    getCurrentTime()
  }

  const setProgress = (time: number, maxTime?: number) => {
    if (!playerState.musicInfo.id) return
    setNowPlayTime(time)
    updateScrobblePlayTime(time)
    syncLyricClock(
      time * 1000,
      playerState.isPlay,
      settingState.setting['player.playbackRate'] || 1
    )
    void setCurrentTime(time)
    if (maxTime != null) {
      setMaxplayTime(maxTime)
      updateScrobbleTotalTime(maxTime)
    }
  }

  const handlePlay = () => {
    void getMaxTime()
    startUpdateTimeout()
  }

  const handlePause = () => {
    clearUpdateTimeout()
    flushPlayHistory()
    stopLyricClock(playerState.progress.nowPlayTime * 1000)
  }

  const handleStop = () => {
    clearUpdateTimeout()
    flushPlayHistory()
    setNowPlayTime(0)
    setMaxplayTime(0)
    stopLyricClock(0)
  }

  const handleError = () => {
    clearUpdateTimeout()
  }

  const handleSetPlayInfo = () => {
    handlePause()
    if (!playerState.playMusicInfo.isTempPlay) {
      const playMusicInfo = playerState.playMusicInfo
      if (!playMusicInfo.listId) return

      const playInfoToSave: LX.Player.SavedPlayInfo = {
        time: playerState.progress.nowPlayTime,
        maxTime: playerState.progress.maxPlayTime,
        listId: playMusicInfo.listId,
        index: playerState.playInfo.playIndex,
        sourceListId: playMusicInfo.sourceListId ?? null,
        musicId: currentMusicId(),
      }

      if (playMusicInfo.listId === LIST_IDS.TEMP) {
        playInfoToSave.tempMeta = listState.tempListMeta
      }

      void savePlayInfo(playInfoToSave)
    }
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (keys.includes('player.playbackRate')) startUpdateTimeout()
  }

  const handleScreenStateChanged: Parameters<typeof onScreenStateChange>[0] = (state) => {
    isScreenOn = state == 'ON'
    if (isScreenOn) {
      if (playerState.isPlay) startUpdateTimeout()
    } else clearUpdateTimeout()
  }

  AppState.addEventListener('change', (state) => {
    if (state == 'active' && !isScreenOn) handleScreenStateChanged('ON')
    if (state == 'background') flushPlayHistory()
  })

  global.app_event.on('play', handlePlay)
  global.app_event.on('pause', handlePause)
  global.app_event.on('stop', handleStop)
  global.app_event.on('error', handleError)
  global.app_event.on('setProgress', setProgress)
  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.state_event.on('configUpdated', handleConfigUpdated)
  onScreenStateChange(handleScreenStateChanged)
}
