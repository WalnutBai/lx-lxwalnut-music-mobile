import { createLog, LOG_SOURCE } from '@/utils/log'
import playerState from '@/store/player/state'

const writer = createLog(LOG_SOURCE.AUDIOFX, 'music')

const getMusicId = (): string => {
  try {
    const info = playerState.playMusicInfo?.musicInfo
    return info && info.id ? String(info.id) : 'none'
  } catch {
    return 'none'
  }
}

export const logError = (...msgs: any[]): void => {
  writer.error(`music=${getMusicId()}`, ...msgs)
}
