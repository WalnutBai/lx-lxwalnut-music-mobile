const bootT0 = Date.now()
const logs: string[] = []

export const bootLog = (...msgs: any[]) => {
  const line = `[BOOT][boot] +${Date.now() - bootT0}ms ${msgs
    .map((m) => (typeof m == 'string' ? m : JSON.stringify(m)))
    .join(' ')}`
  logs.push(line)
}

export const getBootLog = () => {
  return logs.join('\n')
}
