import { log } from '@/utils/log'

export const preloadLog = {
  init() {},
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('[播放音频] [预加载] ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('[播放音频] [预加载] ', ...msgs)
  },
}

export default preloadLog
