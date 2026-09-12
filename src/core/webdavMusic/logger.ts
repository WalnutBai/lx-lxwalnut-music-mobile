import { log } from '@/utils/log'

export const webDAVLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('[同步备份] [WebDAV] ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('[同步备份] [WebDAV] ', ...msgs)
  },
}
