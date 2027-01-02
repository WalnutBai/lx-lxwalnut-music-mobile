import { NativeModules } from 'react-native'
import {
  play as lrcPlay,
  setLyric as lrcSetLyric,
  pause as lrcPause,
  setPlaybackRate as lrcSetPlaybackRate,
  toggleTranslation as lrcToggleTranslation,
  toggleRoma as lrcToggleRoma,
  init as lrcInit,
} from '@/plugins/lyric'
import {
  playDesktopLyric,
  setDesktopLyric,
  pauseDesktopLyric,
  setDesktopLyricPlaybackRate,
  toggleDesktopLyricTranslation,
  toggleDesktopLyricRoma,
} from '@/core/desktopLyric'
import { getPosition } from '@/plugins/player'
import playerState from '@/store/player/state'

/**
 * init lyric
 */
export const init = async () => {
  return lrcInit()
}

/**
 * set lyric
 * @param lyric lyric str
 * @param translation lyric translation
 */
const handleSetLyric = async (
  lyric: string,
  translation = '',
  romalrc = '',
  wordLyric?: string
) => {
  lrcSetLyric(lyric, translation, romalrc, wordLyric)
  await setDesktopLyric(lyric, translation, romalrc, wordLyric)
}

/**
 * play lyric
 * @param time play time
 */
export const handlePlay = (time: number) => {
  lrcPlay(time)
  void playDesktopLyric(time)
}

/**
 * pause lyric
 */
export const pause = () => {
  lrcPause()
  void pauseDesktopLyric()
}

/**
 * stop lyric
 */
export const stop = () => {
  void handleSetLyric('')
}

/**
 * set playback rate
 * @param playbackRate playback rate
 */
export const setPlaybackRate = async (playbackRate: number) => {
  lrcSetPlaybackRate(playbackRate)
  await setDesktopLyricPlaybackRate(playbackRate)
  if (playerState.isPlay) {
    setTimeout(() => {
      void getPosition().then((position) => {
        handlePlay(position * 1000)
      })
    })
  }
}

/**
 * toggle show translation
 * @param isShowTranslation is show translation
 */
export const toggleTranslation = async (isShowTranslation: boolean) => {
  lrcToggleTranslation(isShowTranslation)
  await toggleDesktopLyricTranslation(isShowTranslation)
  if (playerState.isPlay) play()
}

/**
 * toggle show roma lyric
 * @param isShowLyricRoma is show roma lyric
 */
export const toggleRoma = async (isShowLyricRoma: boolean) => {
  lrcToggleRoma(isShowLyricRoma)
  await toggleDesktopLyricRoma(isShowLyricRoma)
  if (playerState.isPlay) play()
}

export const play = () => {
  void getPosition().then((position) => {
    handlePlay(position * 1000)
    setTimeout(() => {
      if (!playerState.isPlay) return
      void getPosition().then((pos) => {
        handlePlay(pos * 1000)
      })
    }, 500)
  })
}

// [vivo-car-lyric] 记录最近一次下发的整曲歌词，避免同一首歌歌词重试/瞬时空冲掉宿主歌词状态
let lastWholeLyricsSongKey = ''
let clearWholeLyricsTimer: ReturnType<typeof setTimeout> | null = null

export const setLyric = async () => {
  if (!playerState.musicInfo.id) return
  // [vivo-car-lyric] 同步整曲 LRC 到 MediaSession，供 vivo 智能车载大组件显示多行歌词
  try {
    const songKey = `${playerState.musicInfo.id}`
    const lrc = playerState.musicInfo.lrc ?? ''
    if (clearWholeLyricsTimer) {
      clearTimeout(clearWholeLyricsTimer)
      clearWholeLyricsTimer = null
    }
    // 非空时总是重发，避免宿主整曲歌词缓存被重置后无法恢复
    if (lrc) {
      NativeModules.LyricModule?.setWholeLyrics?.(lrc, playerState.musicInfo.name ?? '')
      lastWholeLyricsSongKey = songKey
    } else if (songKey !== lastWholeLyricsSongKey && lastWholeLyricsSongKey !== '') {
      // 切歌瞬间歌词可能尚未加载，延迟确认后再清空，避免宿主收到空整曲歌词退化为大封面
      clearWholeLyricsTimer = setTimeout(() => {
        clearWholeLyricsTimer = null
        if (playerState.musicInfo.lrc) return
        NativeModules.LyricModule?.setWholeLyrics?.('')
        lastWholeLyricsSongKey = songKey
      }, 4000)
    }
  } catch {}
  if (playerState.musicInfo.lrc) {
    const tlrc = playerState.musicInfo.tlrc ?? ''
    const rlrc = playerState.musicInfo.rlrc ?? ''
    const lxlrc = playerState.musicInfo.lxlrc ?? ''
    await handleSetLyric(playerState.musicInfo.lrc, tlrc, rlrc, lxlrc)
  }

  if (playerState.isPlay) play()
}
