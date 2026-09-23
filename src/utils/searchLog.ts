import { log } from '@/utils/log'

export const searchLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('SEARCH ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('SEARCH ', ...msgs)
  },
}

export default searchLog
