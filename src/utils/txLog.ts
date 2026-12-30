import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.ACCOUNT, 'tx')

export const txLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    writer.warn(...msgs)
  },
  error(...msgs: unknown[]) {
    writer.error(...msgs)
  },
}
