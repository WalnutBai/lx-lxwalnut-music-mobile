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
import settingState from '@/store/setting/state'
import { getLogFilter } from './debugLog'

const logPath = temporaryDirectoryPath + '/error.log'
const sourceTestLogPath = temporaryDirectoryPath + '/source_test.log'
const MAX_LOG_SIZE = 5 * 1024 * 1024
const READ_LIMIT = 1 * 1024 * 1024

type LogType = 'INFO' | 'WARN' | 'ERROR'
type LogEntry = { time: string; type: LogType; text: string }

const trimLogFile = async () => {
  try {
    const info = await stat(logPath)
    if (info.size > MAX_LOG_SIZE) {
      await unlink(logPath)
      await writeFile(logPath, '')
    }
  } catch {
    // 日志失败不能影响应用。
  }
}

const logTools = {
  tempLog: [] as LogEntry[] | null,
  writeLog(msg: string) {
    void appendFile(logPath, '\n----lx log----\n' + msg)
    void trimLogFile()
  },
  async initLogFile() {
    try {
      if (!(await existsFile(logPath))) await writeFile(logPath, '')
      await trimLogFile()
      if (this.tempLog?.length) {
        this.writeLog(
          this.tempLog
            .map((entry) => `${entry.time} ${entry.type} ${entry.text}`)
            .join('\n----lx log----\n')
        )
      }
      this.tempLog = null
    } catch {
      // 日志初始化失败不能覆盖应用本身的错误处理。
    }
  },
}

const redactString = (value: string): string =>
  value
    .replace(
      /(["']?(?:cookie|token|secret|password|passwd|authorization|securityurl|captcha|qimei|clientsign|phone|mobile|cellphone)["']?\s*[=:]\s*["']?)([^,"';}\s]+)(["']?)/gi,
      '$1[REDACTED]$3'
    )
    .replace(
      /((?:MUSIC_U|MUSIC_A|serviceToken|musickey|qqmusic_key|qm_keyst|p_skey|skey)=)[^;\s]+/gi,
      '$1[REDACTED]'
    )
    .replace(
      /([?&](?:token|secret|password|authorization|captcha|signature|clientSign|phone|mobile|cellphone)=)[^&\s]+/gi,
      '$1[REDACTED]'
    )
    .replace(/KGCodeTX\|[^\s]+/gi, 'KGCodeTX|[REDACTED]')
    .replace(/(手机号\s*[=:]?\s*)\d{5,20}/g, '$1[REDACTED]')

const sanitizeValue = (value: unknown, seen = new WeakSet<object>()): unknown => {
  if (typeof value === 'string') return redactString(value)
  if (value instanceof Error) return redactString(value.stack ?? value.message)
  if (typeof value !== 'object' || value === null) return value
  if (seen.has(value)) return '[Circular]'
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, seen))

  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (
      /cookie|token|secret|password|passwd|authorization|securityurl|captcha|qimei|musickey/i.test(
        key
      )
    ) {
      result[key] = '[REDACTED]'
    } else {
      result[key] = sanitizeValue(item, seen)
    }
  }
  return result
}

export const formatLogMessage = (msgs: unknown[]): string =>
  msgs
    .map((msg) => {
      const value = sanitizeValue(msg)
      if (typeof value === 'string') return value
      if (value === undefined) return 'Unknown error (undefined)'
      if (value === null) return 'Unknown error (null)'
      return JSON.stringify(value) ?? String(value)
    })
    .join(' ')
    .replace(/\s*\n\s*/g, ' ↵ ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

const isXiaoaiMessage = (msg: string): boolean =>
  /\[小爱控制\]|\[小爱服务\]|\[小爱推送\]|\[歌单服务\]|\[小爱打断\]|\[推送验证\]|\[对话API\]|Xiaoai|xiaomusic/i.test(
    msg
  )

const isAccountMessage = (msg: string): boolean =>
  /\[账号登录\]|\[登录\]|\[续杯\]|UserAPI|KgLogin|Verify|Cookie|Token|验证码|QIMEI|serviceToken|小米登录/i.test(
    msg
  )

const isAudioFxMessage = (msg: string): boolean => /\[AudioFx-UI\]|均衡器|音效/i.test(msg)

const isPlayerMessage = (msg: string): boolean =>
  /\[播放音频\]|\[播放策略\]|\[MV\]|\[预加载\]|\[音质|\[Player\]|\[Playback\]|播放器|播放 URL/i.test(
    msg
  )

const isSearchMessage = (msg: string): boolean =>
  /\[搜索匹配\]|\[Search|\[Bilibili Search\]|搜索|匹配/i.test(msg)

const isSyncMessage = (msg: string): boolean =>
  /\[同步备份\]|\[auth\]|Sync|WebDAV|备份|恢复|冲突/i.test(msg)

const isEvidenceInfo = (msg: string): boolean =>
  /失败|异常|错误|重试|超时|无效|无法|不支持|拒绝|缺少|未找到|回退|冲突|状态|耗时|实际|解析|校验|疑似|风控|频率受限/i.test(
    msg
  )

const isOptionalLogEnabled = (msg: string): boolean => {
  if (settingState.setting['common.isEnableLog'] !== true) return false
  if (isXiaoaiMessage(msg)) return settingState.setting['common.isEnableXiaoaiLog'] === true
  if (isAccountMessage(msg)) return settingState.setting['common.isEnableAccountLog'] === true
  if (isAudioFxMessage(msg)) return settingState.setting['player.isEnableAudioFxLog'] === true
  if (isPlayerMessage(msg)) return settingState.setting['common.isEnablePlayerLog'] === true
  if (isSearchMessage(msg)) return settingState.setting['common.isEnableSearchLog'] === true
  if (isSyncMessage(msg)) return settingState.setting['common.isEnableSyncLog'] === true
  return true
}

const append = (type: LogType, msgs: unknown[]) => {
  const message = formatLogMessage(msgs)
  if (!message || message.startsWith('%c')) return
  const time = new Date().toLocaleString()
  if (logTools.tempLog) logTools.tempLog.push({ type, time, text: message })
  else logTools.writeLog(`${time} ${type} ${message}`)
}

export const init = async () => logTools.initLogFile()

export const getLogs = async () => {
  try {
    const info = await stat(logPath)
    if (info.size > READ_LIMIT) {
      const position = Math.max(0, info.size - READ_LIMIT)
      return await RNFS.read(logPath, READ_LIMIT, position, 'utf8')
    }
  } catch {
    // 文件不存在时由 readFile 统一处理。
  }
  return readFile(logPath)
}

export const clearLogs = async () => unlink(logPath).then(async () => writeFile(logPath, ''))

export const log = {
  info(...msgs: unknown[]) {
    const message = formatLogMessage(msgs)
    if (!isEvidenceInfo(message) || !isOptionalLogEnabled(message)) return
    append('INFO', [message])
  },
  warn(...msgs: unknown[]) {
    const message = formatLogMessage(msgs)
    if (!isOptionalLogEnabled(message)) return
    append('WARN', [message])
  },
  error(...msgs: unknown[]) {
    const message = formatLogMessage(msgs)
    if (!isOptionalLogEnabled(message)) return
    append('ERROR', [message])
  }
}

export const getSourceTestLogs = async () => readFile(sourceTestLogPath)
export const clearSourceTestLogs = async () =>
  unlink(sourceTestLogPath).then(async () => writeFile(sourceTestLogPath, ''))

const writeSourceTestLog = (msg: string) => {
  const time = new Date().toLocaleString()
  console.log(`[源测试] ${msg}`)
  void appendFile(sourceTestLogPath, `\n----lx source test log----\n${time} LOG ${msg}`)
}

export const sourceTestLog = {
  info(...msgs: unknown[]) {
    if (!getLogFilter('source_test') || !getLogFilter('source_test_detail')) return
    const msg = formatLogMessage(msgs)
    if (!msg.startsWith('%c')) writeSourceTestLog(msg)
  },
  event(detail: string, compact: string) {
    if (!getLogFilter('source_test')) return
    writeSourceTestLog(getLogFilter('source_test_detail') ? detail : compact)
  },
  compact(msg: string) {
    if (!getLogFilter('source_test') || getLogFilter('source_test_detail')) return
    writeSourceTestLog(msg)
  },
}
