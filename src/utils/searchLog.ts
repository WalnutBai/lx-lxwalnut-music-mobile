import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.SEARCH, 'search')

export const searchLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    writer.warn(...msgs)
  },
  error(...msgs: unknown[]) {
    writer.error(...msgs)
  },
}

export default searchLog
