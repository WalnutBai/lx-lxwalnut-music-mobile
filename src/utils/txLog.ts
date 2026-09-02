import { log } from '@/utils/log'

export const txLog = {
  warn(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    log.warn('[TX] ' + msg)
  },
  error(...msgs: any[]) {
    if (!global.lx.isEnableLog) return
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    log.error('[TX] ' + msg)
  },
}
