import { toast } from '@/utils/tools'

const MAX_CONSECUTIVE_FAILED_SKIP = 5

let consecutiveFailedSkip = 0
let lastCountedSongId = ''


export const resetFailedSkipCount = () => {
  if (consecutiveFailedSkip === 0) return
  console.log(`PLAY_GUARD event=reset previous_count=${consecutiveFailedSkip}`)
  consecutiveFailedSkip = 0
  lastCountedSongId = ''
}


export const guardFailedSkip = async (songId?: string): Promise<boolean> => {
  if (songId && songId === lastCountedSongId) {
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
  
  const { pause } = await import('./player')
  await pause()
  return true
}
