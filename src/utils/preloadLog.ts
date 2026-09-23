import { log } from '@/utils/log'

export const preloadLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('PLAYER ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('PLAYER ', ...msgs)
  },
}

export default preloadLog
