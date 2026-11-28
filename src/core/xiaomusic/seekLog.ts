import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.XIAOAI, 'seek')

export interface XiaomiSeekTraceEntry {
  id: number
  time: string
  traceId: string
  stage: string
  level: 'info' | 'warn' | 'error'
  message: string
}

type SeekTraceListener = (entry: XiaomiSeekTraceEntry) => void

const listeners = new Set<SeekTraceListener>()
let sequence = 0

export const emitXiaomiSeekTrace = (
  traceId: string,
  stage: string,
  message: string,
  level: XiaomiSeekTraceEntry['level'] = 'info'
): void => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  const entry: XiaomiSeekTraceEntry = {
    id: ++sequence,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    traceId,
    stage,
    level,
    message,
  }
  writer[level](`trace=${traceId} stage=${stage} ${message}`)
  for (const listener of listeners) listener(entry)
}

export const addXiaomiSeekTraceListener = (listener: SeekTraceListener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
