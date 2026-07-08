import { log } from '@/utils/log'

export const txLog = {
  info(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs.map(m => typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)).join(' ')
    log.info('[TX] ' + msg)
  },
  warn(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs.map(m => typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)).join(' ')
    log.warn('[TX] ' + msg)
  },
  error(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs.map(m => typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)).join(' ')
    log.error('[TX] ' + msg)
  },
  debug(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs.map(m => typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)).join(' ')
    log.info('[TX DEBUG] ' + msg)
  },
};
