import { log } from '@/utils/log'

export const webDAVLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('SYNC ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('SYNC ', ...msgs)
  },
}
