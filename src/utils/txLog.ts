import { log } from '@/utils/log'

export const txLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    log.warn('[账号登录] [QQ] ', ...msgs)
  },
  error(...msgs: unknown[]) {
    log.error('[账号登录] [QQ] ', ...msgs)
  },
}
