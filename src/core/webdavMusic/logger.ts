import { createLog, LOG_SOURCE } from '@/utils/log'

const writer = createLog(LOG_SOURCE.SYNC, 'webdav')

export const webDAVLog = {
  info(..._msgs: unknown[]) {},
  warn(...msgs: unknown[]) {
    writer.warn(...msgs)
  },
  error(...msgs: unknown[]) {
    writer.error(...msgs)
  },
}

// Shared sync emits bounded status events through the existing log filter.
export const webDAVSyncLog = writer
