import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.PLAYER, 'player')

export const playerLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    writer.warn(...msgs)
  },
  error(...msgs: unknown[]) {
    writer.error(...msgs)
  },
}

export default playerLog
