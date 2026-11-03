import { toast } from '@/utils/tools'

/*
  播放失败自动跳曲的防刷屏保护（2026-11-03）

  场景：音源插件整体不可用（插件挂了 / 源站全挂 / 网络断了）时，「播放下一首」策略会对
  整张列表疯狂跳曲 —— 每首取不到链接 → 跳到下一首 → 又失败 → 再跳，停不下来。

  规则：连续 5 首「跳曲后仍然播放失败」就判定为整体故障，而不是单曲问题：
  弹 Toast 提醒 + 暂停播放，把循环掐断。
  计数只在「真正播放出声」时归零（playerEvent 的 playerPlaying 事件），所以只拦连续失败。
  同一首歌重复进入策略只记一次，避免一次失败被算成多次。
*/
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
