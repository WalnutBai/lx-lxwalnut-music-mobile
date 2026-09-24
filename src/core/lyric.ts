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
// import settingState from '@/store/setting/state'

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
    // ⚠️ 启动恢复链路中 Playing 事件 / seek 到恢复进度 / 歌词加载三者时序不保证：
    // 首次同步可能拿到偏移位置（甚至被原生空行守卫丢弃），而整首歌期间状态一直是
    // Playing，不会再有 play 事件纠正 —— 表现为迷你歌词/桌面歌词从启动起就显示错位
    // 的行，直到下一次播放才恢复。这里延迟复核一次实际播放位置，偏移即被纠正
    // （幂等重新校准，正常情况落在同一行，无感知）。
    setTimeout(() => {
      if (!playerState.isPlay) return
      void getPosition().then((pos) => {
        handlePlay(pos * 1000)
      })
    }, 500)
  })
}

export const setLyric = async () => {
  if (!playerState.musicInfo.id) return
  if (playerState.musicInfo.lrc) {
    const tlrc = playerState.musicInfo.tlrc ?? ''
    const rlrc = playerState.musicInfo.rlrc ?? ''
    const lxlrc = playerState.musicInfo.lxlrc ?? ''
    await handleSetLyric(playerState.musicInfo.lrc, tlrc, rlrc, lxlrc)
  }

  if (playerState.isPlay) play()
}
