import { log } from '@/utils/log'

export const txLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('ACCOUNT platform=tx ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('ACCOUNT platform=tx ', ...msgs)
  },
}
