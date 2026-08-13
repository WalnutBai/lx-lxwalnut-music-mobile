// import { requestStoragePermission } from '@/utils/common'
import {
  temporaryDirectoryPath,
  existsFile,
  appendFile,
  unlink,
  writeFile,
  readFile,
  stat,
} from '@/utils/fs'
import RNFS from 'react-native-fs'
import { getLogFilter } from './debugLog'

const logPath = temporaryDirectoryPath + '/error.log'
const sourceTestLogPath = temporaryDirectoryPath + '/source_test.log'
const MAX_LOG_SIZE = 5 * 1024 * 1024 
const READ_LIMIT = 1 * 1024 * 1024   

const trimLogFile = async () => {
  try {
    const info = await stat(logPath)
    if (info.size > MAX_LOG_SIZE) {
      await unlink(logPath)
      await writeFile(logPath, '')
    }
  } catch { /* ignore */ }
}

const logTools = {
  tempLog: [] as Array<{ time: string; type: 'LOG' | 'WARN' | 'ERROR'; text: string }> | null,
  writeLog(msg: string) {
    console.warn(msg)
    void appendFile(logPath, '\n----lx log----\n' + msg)
    void trimLogFile()
  },
  async initLogFile() {
    try {
      let isExists = await existsFile(logPath)
      // console.log(isExists)
      if (!isExists) await writeFile(logPath, '')
      // 启动时强制清理：无论日志开关状态，都截断超限文件
      // 防止老版本积累的几百兆日志残留
      await trimLogFile()
      if (this.tempLog?.length)
        this.writeLog(
          this.tempLog.map((m) => `${m.time} ${m.type} ${m.text}`).join('\n----lx log----\n')
        )
      this.tempLog = null
    } catch (err) {
      console.log(err)
    }
  },
}

export const init = async () => {
  return logTools.initLogFile()
}

export const getLogs = async () => {
  try {
    const info = await stat(logPath)
    if (info.size > READ_LIMIT) {
      const position = Math.max(0, info.size - READ_LIMIT)
      return await RNFS.read(logPath, READ_LIMIT, position, 'utf8')
    }
  } catch { /* ignore */ }
  return readFile(logPath)
}

export const clearLogs = async () => {
  return unlink(logPath).then(async () => writeFile(logPath, ''))
}

const FILTERED_LOG_TAGS = ['[在线播放]', '[在线匹配源]']

const shouldFilterLog = (msg: string): boolean => {
  for (const tag of FILTERED_LOG_TAGS) {
    if (msg.includes(tag)) return true
  }
  return false
}

export const log = {
  info(...msgs: any[]) {
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    if (msg.startsWith('%c')) return
    if (shouldFilterLog(msg)) return
    const time = new Date().toLocaleString()
    if (logTools.tempLog) {
      logTools.tempLog.push({ type: 'LOG', time, text: msg })
    } else logTools.writeLog(`${time} LOG ${msg}`)
  },
  warn(...msgs: any[]) {
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    if (shouldFilterLog(msg)) return
    const time = new Date().toLocaleString()
    if (logTools.tempLog) {
      logTools.tempLog.push({ type: 'WARN', time, text: msg })
    } else logTools.writeLog(`${time} WARN ${msg}`)
  },
  error(...msgs: any[]) {
    const msg = msgs
      .map((m) =>
        typeof m == 'string' ? m : m instanceof Error ? (m.stack ?? m.message) : JSON.stringify(m)
      )
      .join(' ')
    if (shouldFilterLog(msg)) return
    const time = new Date().toLocaleString()
    if (logTools.tempLog) {
      logTools.tempLog.push({ type: 'ERROR', time, text: msg })
    } else {
      logTools.writeLog(`${time} ERROR ${msg}`)
    }
  },
}

export const getSourceTestLogs = async () => {
  return readFile(sourceTestLogPath)
}

export const clearSourceTestLogs = async () => {
  return unlink(sourceTestLogPath).then(async () => writeFile(sourceTestLogPath, ''))
}

const writeSourceTestLog = (msg: string) => {
  const time = new Date().toLocaleString()
  console.log(`[源测试] ${msg}`)
  void appendFile(sourceTestLogPath, `\n----lx source test log----\n${time} LOG ${msg}`)
}

const formatLogMessage = (msgs: unknown[]): string => msgs
  .map((msg) => typeof msg == 'string' ? msg : msg instanceof Error ? (msg.stack ?? msg.message) : JSON.stringify(msg))
  .join(' ')

export const sourceTestLog = {
  /** 仅在“音源日志详情”开启时输出。 */
  info(...msgs: unknown[]) {
    if (!getLogFilter('source_test') || !getLogFilter('source_test_detail')) return
    const msg = formatLogMessage(msgs)
    if (!msg.startsWith('%c')) writeSourceTestLog(msg)
  },
  /** 详情开启时输出原文；关闭时只输出指定的精简事件。 */
  event(detail: string, compact: string) {
    if (!getLogFilter('source_test')) return
    writeSourceTestLog(getLogFilter('source_test_detail') ? detail : compact)
  },
  /** 仅在“音源日志详情”关闭时输出。 */
  compact(msg: string) {
    if (!getLogFilter('source_test') || getLogFilter('source_test_detail')) return
    writeSourceTestLog(msg)
  },
}

/*
if (process.env.NODE_ENV !== 'development') {
  const logPath = externalDirectoryPath + '/debug.log'

  let tempLog = []

  const log = window.console.log
  const error = window.console.error
  const warn = window.console.warn

  const writeLog = msg => appendFile(logPath, '\n' + msg)

  window.console.log = (...msgs) => {
    log(...msgs)
    const msg = msgs.map(m => typeof m == 'string' ? m : JSON.stringify(m)).join(' ')
    if (msg.startsWith('%c')) return
    const time = new Date().toLocaleString()
    if (tempLog) {
      tempLog({ type: 'LOG', time, text: msg })
    } else writeLog(`${time} LOG ${msg}`)
  }
  window.console.error = (...msgs) => {
    error(...msgs)
    const msg = msgs.map(m => typeof m == 'string' ? m : JSON.stringify(m)).join(' ')
    const time = new Date().toLocaleString()
    if (tempLog) {
      tempLog({ type: 'ERROR', time, text: msg })
    } else writeLog(`${time} ERROR ${msg}`)
  }
  window.console.warn = (...msgs) => {
    warn(...msgs)
    const msg = msgs.map(m => typeof m == 'string' ? m : JSON.stringify(m)).join(' ')
    const time = new Date().toLocaleString()
    if (tempLog) {
      tempLog({ type: 'WARN', time, text: msg })
    } else writeLog(`${time} WARN ${msg}`)
  }

  const init = async() => {
    try {
      let result = await requestStoragePermission()
      if (!result) return
      let isExists = await existsFile(logPath)
      console.log(logPath, isExists)
      if (!isExists) await writeFile(logPath, '')
      writeLog(tempLog(m => `${m.time} ${m.type} ${m.text}`).join('\n'))
      tempLog = null
    } catch (err) {
      console.error(err)
    }
  }


  init()
}

 */
