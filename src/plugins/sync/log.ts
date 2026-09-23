import { log as writeLog } from '@/utils/log'

export default {
  r_info(..._params: unknown[]) {},
  r_warn(...params: unknown[]) {
    writeLog.warn('SYNC ', ...params)
  },
  r_error(...params: unknown[]) {
    writeLog.error('SYNC ', ...params)
  },
  info(..._params: unknown[]) {},
  warn(...params: unknown[]) {
    writeLog.warn('SYNC ', ...params)
  },
  error(...params: unknown[]) {
    writeLog.error('SYNC ', ...params)
  },
}
