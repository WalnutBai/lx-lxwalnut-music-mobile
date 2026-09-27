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

// 开发者诊断日志：仅 DEV 输出，用户侧（release 包）完全不可见。
// 注意：babel.config.js 的 transform-remove-console 在 production 下 `exclude: ['error', 'warn']`，
// 即 console.warn/error 不会被剥离、仍会落 logcat，所以不能依赖它，必须显式用 __DEV__ 门控
// （release 时 __DEV__ 为 false，babel 会连同调用整段消除）。
export const devLog = (...args: unknown[]) => {
  if (__DEV__) console.warn(...args)
}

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

// 用户面板日志统一规范（docs/用户面板统一日志规范.md）：
// 正文格式为 `MODULE event key=value ...`，模块名必须位于行首。
// 分类匹配据此只认行首模块名，不再匹配中文前缀。
const isXiaoaiMessage = (msg: string): boolean => /^XIAOAI\b/.test(msg)

const isAccountMessage = (msg: string): boolean => /^ACCOUNT\b/.test(msg)

const isAudioFxMessage = (msg: string): boolean => /^AUDIOFX\b/.test(msg)

const isPlayerMessage = (msg: string): boolean => /^PLAYER\b/.test(msg)

const isSearchMessage = (msg: string): boolean => /^SEARCH\b/.test(msg)

const isSyncMessage = (msg: string): boolean => /^SYNC\b/.test(msg)

const isPluginMessage = (msg: string): boolean => /^\[插件日志\]/.test(msg)

// INFO 级仅记录诊断证据（回退、降级、风控、状态迁移），成功类日志一律静默。
// 英文词表与规范 reason 枚举对应；保留中文词兜底，命中即说明存在漏改的旧埋点。
const isEvidenceInfo = (msg: string): boolean =>
  /failed|failure|error|retry|retries|timeout|expired|fallback|fallback_to|skipped|skip|unreachable|invalid|unsupported|not_found|conflict|rate_limited|risk_control|refused|denied|missing|cancelled|decode_failed|parse_failed|empty_result|unknown|crash|exception|abort|exhausted|degraded|blocked|状态|耗时|风控|频率受限/i.test(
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
  if (isPluginMessage(msg)) return settingState.setting['common.isEnablePluginLog'] === true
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

// 插件日志（用户自定义音源脚本的 console.log）：原生侧已限流（每秒 20 条）。
// 受「总日志开关 common.isEnableLog」+「插件日志 common.isEnablePluginLog」双开关控制
//（分类判定在 isOptionalLogEnabled 的 isPluginMessage 分支），不做证据级过滤——
// 插件脚本是第三方写的，无法遵守内部 `MODULE event` 日志规范。
// 密钥脱敏由 formatLogMessage -> redactString 统一处理。
export const pluginLog = (...msgs: unknown[]) => {
  const message = formatLogMessage(msgs)
  if (!message || !isOptionalLogEnabled(message)) return
  append('INFO', [message])
}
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
