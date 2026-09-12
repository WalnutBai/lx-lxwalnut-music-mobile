import { log } from '@/utils/log'

export const searchLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('[搜索匹配] ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('[搜索匹配] ', ...msgs)
  },
}

export default searchLog
