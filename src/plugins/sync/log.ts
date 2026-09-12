import { log as writeLog } from '@/utils/log'

export default {
  r_info(..._params: unknown[]) {},
  r_warn(...params: unknown[]) {
    writeLog.warn('[同步备份] ', ...params)
  },
  r_error(...params: unknown[]) {
    writeLog.error('[同步备份] ', ...params)
  },
  info(..._params: unknown[]) {},
  warn(...params: unknown[]) {
    writeLog.warn('[同步备份] ', ...params)
  },
  error(...params: unknown[]) {
    writeLog.error('[同步备份] ', ...params)
  },
}
