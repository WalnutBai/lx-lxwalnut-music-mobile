import { log } from '@/utils/log'

export const txLog = {
  // info 为调试级日志：不额外检查 isEnableLog，确保排查问题时必定输出
  // （此前 txLog 只有 warn/error，调用 txLog.info 会抛 "txLog.info is not a function"，
  //   导致 QQ 用户数据接口在打第一行日志时就崩溃、什么都拿不到）。
  info(...msgs: any[]) {
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    log.info('[TX] ' + msg)
  },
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
