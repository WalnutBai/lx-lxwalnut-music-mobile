import { DeviceEventEmitter, NativeModules } from 'react-native'
import {
  init as initLyricPlayer,
  toggleTranslation,
  toggleRoma,
  play,
  pause,
  stop,
  setLyric,
  setPlaybackRate,
} from '@/core/lyric'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import {
  onDesktopLyricPositionChange,
  onDesktopLyricLockChange,
  showDesktopLyric,
  onLyricLinePlay,
  showRemoteLyric,
} from '@/core/desktopLyric'
import playerState from '@/store/player/state'
import { updateNowPlayingTitles } from '@/plugins/player/utils'
import { setLastLyric } from '@/core/player/playInfo'
import { state } from '@/plugins/player/playList'
import { collectMusic, uncollectMusic } from '@/core/player/player'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'

const getPlayingSongId = (): string => {
  const info = playerState.playMusicInfo?.musicInfo
  if (info) return 'progress' in info ? info.metadata.musicInfo.id : info.id
  return playerState.musicInfo?.id ?? ''
}

/** [vivo-car-lyric] 收藏歌曲保存在列表存储中，listState.loveList 只有 id/name，没有 list */
const isSongCollected = async (songId: string): Promise<boolean> => {
  try {
    const list = await getListMusics(LIST_IDS.LOVE)
    return Array.isArray(list) && list.some((item) => item.id === songId)
  } catch {
    return false
  }
}

/** [vivo-car-lyric] 同步当前歌曲是否已收藏到本地「我的收藏」到车载组件收藏按钮 */
const syncCarCollectState = () => {
  try {
    const songId = getPlayingSongId()
    if (!songId) return
    void isSongCollected(songId).then((collected) => {
      try {
        NativeModules.LyricModule?.setCollectState?.(collected)
      } catch {}
    })
  } catch {}
}

/** [vivo-car-lyric] 接收车载组件收藏按钮，同步切换本地「我的收藏」并立即回写按钮状态 */
const initCarCollect = () => {
  DeviceEventEmitter.addListener('vivo-car-collect', () => {
    try {
      const songId = getPlayingSongId()
      if (!songId) return
      void isSongCollected(songId).then((collected) => {
        try {
          if (collected) uncollectMusic()
          else collectMusic()
          NativeModules.LyricModule?.setCollectState?.(!collected)
        } catch {}
      })
    } catch {}
  })
  global.app_event.on('myListMusicUpdate', syncCarCollectState)
  syncCarCollectState()
}

const updateRemoteLyric = async (lrc?: string) => {
  setLastLyric(lrc)
  // [vivo-car-lyric] 对齐 vivo 音乐 refreshBluetoothAlbum：蓝牙歌词刷新时保持真实歌名/歌手，
  // 不把歌词行写入主 MediaSession 的 TITLE/ARTIST，避免车载大组件标题栏错位
  void updateNowPlayingTitles(
    (state.prevDuration || 0) * 1000,
    playerState.musicInfo.name,
    playerState.musicInfo.singer ?? '',
    playerState.musicInfo.album ?? ''
  )
}

export default async (setting: LX.AppSetting) => {
  await initLyricPlayer()
  await Promise.all([
    setPlaybackRate(setting['player.playbackRate']),
    toggleTranslation(setting['player.isShowLyricTranslation']),
    toggleRoma(setting['player.isShowLyricRoma']),
  ])

  if (setting['desktopLyric.enable']) {
    showDesktopLyric().catch(() => {
      updateSetting({ 'desktopLyric.enable': false })
    })
  }
  if (setting['player.isShowBluetoothLyric']) {
    showRemoteLyric(true).catch(() => {
      updateSetting({ 'player.isShowBluetoothLyric': false })
    })
  }
  onDesktopLyricPositionChange((position) => {
    updateSetting({
      'desktopLyric.position.x': position.x,
      'desktopLyric.position.y': position.y,
    })
  })
  onDesktopLyricLockChange((isLock) => {
    if (settingState.setting['desktopLyric.isLock'] !== isLock) {
      updateSetting({ 'desktopLyric.isLock': isLock })
    }
  })
  onLyricLinePlay(({ text, extendedLyrics }) => {
    // [vivo-car-lyric] 对齐 vivo 音乐 refreshLyricForCar：逐句歌词独立下发，
    // 驱动车载中/小组件单行滚动，不依赖蓝牙歌词开关，也不改写主标题
    if (text) NativeModules.LyricModule?.setCurrentLyricLine?.(text)
    // 系统级歌词行（通知栏 / 锁屏 / 原子岛 / 状态栏）与车载标题栏解耦：
    // 只在蓝牙歌词开关打开时下发歌词行，关闭时清空回落真实歌名/歌手
    if (!settingState.setting['player.isShowBluetoothLyric']) {
      NativeModules.LyricModule?.setNotificationLyricLine?.('')
      return
    }
    NativeModules.LyricModule?.setNotificationLyricLine?.(text ?? '')
    if (!text && !state.isPlaying) {
      void updateRemoteLyric()
    } else {
      void updateRemoteLyric(text)
    }
  })

  initCarCollect()
  global.state_event.on('configUpdated', (keys, settings) => {
    if (keys.includes('player.isShowBluetoothLyric') && !settings['player.isShowBluetoothLyric']) {
      NativeModules.LyricModule?.setNotificationLyricLine?.('')
    }
  })

  global.app_event.on('play', () => {
    syncCarCollectState()
    play()
  })
  global.app_event.on('pause', pause)
  global.app_event.on('stop', stop)
  global.app_event.on('error', pause)
  global.app_event.on('musicToggled', () => {
    syncCarCollectState()
    stop()
  })
  global.app_event.on('lyricUpdated', setLyric)
}
