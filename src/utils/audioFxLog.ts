import { log } from '@/utils/log'
import playerState from '@/store/player/state'

const PREFIX = 'AUDIOFX'

const getMusicId = (): string => {
  try {
    const info = playerState.playMusicInfo?.musicInfo
    return info && info.id ? String(info.id) : 'none'
  } catch {
    return 'none'
  }
}

const wrap = (...msgs: any[]): any[] => [PREFIX, `music=${getMusicId()}`, ...msgs]

export const logError = (...msgs: any[]): void => {
  log.error(...wrap(...msgs))
}
