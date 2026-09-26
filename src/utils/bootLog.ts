// 启动耗时诊断：模块加载时刻即 T0，每条日志带上相对启动的毫秒数，
// 初始化失败弹窗中可直接读出各阶段耗时。
const bootT0 = Date.now()
const logs: string[] = []

export const bootLog = (...msgs: any[]) => {
  const line = `[+${Date.now() - bootT0}ms] ${msgs.map((m) => (typeof m == 'string' ? m : JSON.stringify(m))).join(' ')}`
  logs.push(line)
}

export const getBootLog = () => {
  return logs.join('\n')
}
