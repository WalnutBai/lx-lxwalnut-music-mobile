import { toast } from '@/utils/tools'

const MAX_CONSECUTIVE_FAILED_SKIP = 5

let consecutiveFailedSkip = 0
let lastCountedSongId = ''

/** 播放成功（真实出声）时调用，重置连续失败计数 */
export const resetFailedSkipCount = () => {
  if (consecutiveFailedSkip === 0) return
  console.log(`PLAY_GUARD event=reset previous_count=${consecutiveFailedSkip}`)
  consecutiveFailedSkip = 0
  lastCountedSongId = ''
}

/**
 * 播放失败、准备自动跳下一首之前调用。
 *
 * @param songId 触发失败的歌曲 id（同一首重复进入策略时只计一次）
 * @returns true = 已触发防刷屏保护（调用方不要再跳曲，已经提示并暂停）
 */
export const guardFailedSkip = async (songId?: string): Promise<boolean> => {
  if (songId && songId === lastCountedSongId) {
    console.log(`PLAY_GUARD event=count_skipped reason=duplicate_song id=${songId}`)
    return false
  }
  lastCountedSongId = songId ?? ''
  consecutiveFailedSkip++
  console.log(
    `PLAY_GUARD event=count count=${consecutiveFailedSkip}/${MAX_CONSECUTIVE_FAILED_SKIP} id=${
      songId ?? 'unknown'
    }`
  )
  if (consecutiveFailedSkip < MAX_CONSECUTIVE_FAILED_SKIP) return false

  consecutiveFailedSkip = 0
  lastCountedSongId = ''
  console.log('PLAY_GUARD event=tripped action=toast_and_pause')
  toast(global.i18n.t('player__failure_guard_toast'), 'long')
  // 动态导入避免 player.ts ↔ 本模块的循环依赖
  const { pause } = await import('./player')
  await pause()
  return true
}
