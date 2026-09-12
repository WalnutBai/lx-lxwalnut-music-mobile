import { log } from '@/utils/log'

export const playerLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('[播放音频] ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('[播放音频] ', ...msgs)
  },
}

export default playerLog
