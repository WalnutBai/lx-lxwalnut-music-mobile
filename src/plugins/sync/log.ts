import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.SYNC, 'sync')

export default {
  r_info(..._params: unknown[]) {},
  r_warn(...params: unknown[]) {
    writer.warn(...params)
  },
  r_error(...params: unknown[]) {
    writer.error(...params)
  },
  info(..._params: unknown[]) {},
  warn(...params: unknown[]) {
    writer.warn(...params)
  },
  error(...params: unknown[]) {
    writer.error(...params)
  },
}
