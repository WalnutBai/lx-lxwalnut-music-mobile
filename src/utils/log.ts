import {
  temporaryDirectoryPath,
  existsFile,
  appendFile,
  unlink,
  writeFile,
  readFile,
  stat,
  externalStorageDirectoryPath,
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

export const LOG_SOURCE = {
  APP: 'APP',
  BOOT: 'BOOT',
  PLAYER: 'PLAYER',
  PRELOAD: 'PRELOAD',
  SEARCH: 'SEARCH',
  ACCOUNT: 'ACCOUNT',
  SYNC: 'SYNC',
  XIAOAI: 'XIAOAI',
  AUDIOFX: 'AUDIOFX',
  PLUGIN: 'PLUGIN',
  CAR: 'CAR',
  LOCAL: 'LOCAL',
  DOWNLOAD: 'DOWNLOAD',
  LYRIC: 'LYRIC',
  LIST: 'LIST',
  UI: 'UI',
  VIZ: 'VIZ',
  WEB: 'WEB',
  NET: 'NET',
  MEDIA: 'MEDIA',
  STORAGE: 'STORAGE',
  TEST: 'TEST',
  CRASH: 'CRASH',
  LOCATE: 'LOCATE',
  CLOUD: 'CLOUD',
} as const

export type LogSource = keyof typeof LOG_SOURCE

const SOURCE_NAMES = new Set<string>(Object.keys(LOG_SOURCE))
const DEFAULT_TAG = 'general'
const TAG_PATTERN = /^[a-z][a-z0-9_.-]*$/i
const EVENT_TAG_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/
const EMOJI_PATTERN =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{2049}\u{203C}\u{2139}]/gu

const LEGACY_HEADS: Record<string, [LogSource, string]> = {
  '[源测试]': ['TEST', 'probe'],
  '[LX Music SDK]': ['TEST', 'sdk'],
  '[播放策略]': ['PLAYER', 'quality_strategy'],
  '[音质验证]': ['PLAYER', 'quality_verify'],
  '[音质选择]': ['PLAYER', 'quality_select'],
  '[用户选择音质]': ['PLAYER', 'quality_user'],
  '[本地音质]': ['LOCAL', 'quality'],
  '[听歌统计]': ['PLAYER', 'stats'],
  '[在线播放]': ['PLAYER', 'online'],
  '[在线匹配源]': ['PLAYER', 'online_match'],
  '[歌单加载]': ['LIST', 'load'],
  '[歌词]': ['LYRIC', 'parse'],
  '[定位]': ['LOCATE', 'list'],
  '[小爱拖动]': ['XIAOAI', 'seek'],
  '[插件日志]': ['PLUGIN', 'log'],
  '[Web播放器]': ['WEB', 'player'],
  '[侧边栏]': ['UI', 'drawer'],
  '[调试面板]': ['UI', 'debug'],
}

const SOURCE_SETTING: Partial<Record<LogSource, string>> = {
  XIAOAI: 'common.isEnableXiaoaiLog',
  ACCOUNT: 'common.isEnableAccountLog',
  AUDIOFX: 'player.isEnableAudioFxLog',
  PLAYER: 'common.isEnablePlayerLog',
  PRELOAD: 'common.isEnablePlayerLog',
  SEARCH: 'common.isEnableSearchLog',
  SYNC: 'common.isEnableSyncLog',
  PLUGIN: 'common.isEnablePluginLog',
  CAR: 'common.isEnableCarLog',
}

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
  } catch {}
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
    } catch {}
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

const stripEmoji = (text: string): string =>
  text
    .replace(EMOJI_PATTERN, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

const formatLogMessage = (msgs: unknown[]): string =>
  stripEmoji(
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
  )

type LogHead = { source: LogSource; tag: string; text: string }

const readBracket = (text: string): [string, string] | null => {
  if (!text.startsWith('[')) return null
  const end = text.indexOf(']')
  if (end === -1) return null
  return [text.slice(0, end + 1), text.slice(end + 1).trim()]
}

const resolveHead = (raw: string, source: LogSource, tag: string, deriveTag: boolean): LogHead => {
  let text = raw.trim()
  let src = source
  let tg = tag
  let matchedSource = false
  let tagFixed = false

  const bracket = readBracket(text)
  if (bracket) {
    const mapped = LEGACY_HEADS[bracket[0]]
    const name = bracket[0].slice(1, -1).toUpperCase()
    if (mapped) {
      src = mapped[0]
      tg = mapped[1]
      text = bracket[1]
      matchedSource = true
      tagFixed = true
    } else if (SOURCE_NAMES.has(name)) {
      src = name as LogSource
      text = bracket[1]
      matchedSource = true
      const next = readBracket(text)
      if (next && TAG_PATTERN.test(next[0].slice(1, -1))) {
        tg = next[0].slice(1, -1)
        text = next[1]
        tagFixed = true
      }
    }
  } else {
    const space = text.search(/\s/)
    const token = space === -1 ? text : text.slice(0, space)
    const upper = token.toUpperCase()
    if (token === upper && SOURCE_NAMES.has(upper)) {
      src = upper as LogSource
      text = space === -1 ? '' : text.slice(space + 1).trim()
      matchedSource = true
    }
  }

  if (deriveTag && !tagFixed) {
    const space = text.search(/\s/)
    const token = space === -1 ? text : text.slice(0, space)
    if (token && (EVENT_TAG_PATTERN.test(token) || (matchedSource && TAG_PATTERN.test(token)))) {
      tg = token
      text = space === -1 ? '' : text.slice(space + 1).trim()
    }
  }

  return { source: src, tag: tg, text }
}

// WY_CLOUD tells the whole cloud-drive playback story (request/success/failure), keep every line.
const isEvidenceInfo = (msg: string): boolean =>
  /^WY_CLOUD/.test(msg) ||
  /failed|failure|error|retry|retries|timeout|expired|fallback|fallback_to|skipped|skip|unreachable|invalid|unsupported|not_found|conflict|rate_limited|risk_control|refused|denied|missing|cancelled|decode_failed|parse_failed|empty_result|unknown|crash|exception|abort|exhausted|degraded|blocked|github_accel|status|elapsed/i.test(
    msg
  )

const isOptionalLogEnabled = (source: LogSource): boolean => {
  if (settingState.setting['common.isEnableLog'] !== true) return false
  const key = SOURCE_SETTING[source]
  return key ? settingState.setting[key] === true : true
}

const append = (type: LogType, message: string) => {
  const time = new Date().toLocaleString()
  if (logTools.tempLog) logTools.tempLog.push({ type, time, text: message })
  else logTools.writeLog(`${time} ${type} ${message}`)
}

const emit = (type: LogType, source: LogSource, msgs: unknown[], fallbackTag = DEFAULT_TAG) => {
  if (!msgs.length) return
  const [head, ...rest] = msgs
  const isTag =
    typeof head === 'string' &&
    TAG_PATTERN.test(head.trim()) &&
    !SOURCE_NAMES.has(head.trim().toUpperCase())
  const raw = isTag ? formatLogMessage(rest) : formatLogMessage(msgs)
  if (!isTag && raw.startsWith('%c')) return
  const resolved = resolveHead(raw, source, isTag ? head.trim() : fallbackTag, !isTag)
  if (!isOptionalLogEnabled(resolved.source)) return
  // 车机投屏诊断日志需要全量保留（含 env / reconcile / 尺寸同步等状态行），
  // 不受通用 INFO 证据关键词过滤影响，否则关键的状态轨迹会被丢弃。
  if (type === 'INFO' && resolved.source !== 'CAR' && !isEvidenceInfo(resolved.text)) return
  append(type, `[${resolved.source}][${resolved.tag}]${resolved.text ? ' ' + resolved.text : ''}`)
}

export interface LogWriter {
  info(...msgs: unknown[]): void
  warn(...msgs: unknown[]): void
  error(...msgs: unknown[]): void
}

export const createLog = (source: LogSource, tag = DEFAULT_TAG): LogWriter => ({
  info(...msgs: unknown[]) {
    emit('INFO', source, msgs, tag)
  },
  warn(...msgs: unknown[]) {
    emit('WARN', source, msgs, tag)
  },
  error(...msgs: unknown[]) {
    emit('ERROR', source, msgs, tag)
  },
})

export const log = createLog(LOG_SOURCE.APP)
export const carLog = createLog(LOG_SOURCE.CAR, 'cast')

export const playerLog = createLog(LOG_SOURCE.PLAYER, 'player')
export const preloadLog = createLog(LOG_SOURCE.PRELOAD, 'preload')
export const searchLog = createLog(LOG_SOURCE.SEARCH, 'search')
export const txLog = createLog(LOG_SOURCE.ACCOUNT, 'tx')

export const crashLog = (...msgs: unknown[]) => {
  logTools.writeLog(
    `${new Date().toLocaleString()} ERROR [${LOG_SOURCE.APP}][CRASH] ${formatLogMessage(msgs)}`
  )
}

export const init = async () => logTools.initLogFile()

export const getLogs = async () => {
  try {
    const info = await stat(logPath)
    if (info.size > READ_LIMIT) {
      const position = Math.max(0, info.size - READ_LIMIT)
      return await RNFS.read(logPath, READ_LIMIT, position, 'utf8')
    }
  } catch {}
  return readFile(logPath)
}

export const clearLogs = async () => unlink(logPath).then(async () => writeFile(logPath, ''))

// 把完整日志导出成一个 .log 文件到 Download 目录，返回绝对路径。
// 用 RNFS 的 DownloadDirectoryPath（公共目录），用户可在文件管理器直接取到。
export const exportLogs = async (): Promise<string> => {
  const text = await getLogs()
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  let dir: string
  try {
    dir = RNFS.DownloadDirectoryPath
  } catch {
    dir = externalStorageDirectoryPath
  }
  await RNFS.mkdir(dir).catch(() => {})
  const outPath = `${dir}/lx-log-${stamp}.log`
  await RNFS.writeFile(outPath, text || '(empty)', 'utf8')
  return outPath
}

export const getSourceTestLogs = async () => readFile(sourceTestLogPath)

export const pluginLog = (...msgs: unknown[]) => {
  emit('INFO', LOG_SOURCE.PLUGIN, msgs)
}

export const clearSourceTestLogs = async () =>
  unlink(sourceTestLogPath).then(async () => writeFile(sourceTestLogPath, ''))

export const getSourceTestLogMark = async (): Promise<number> => {
  try {
    const text = await readFile(sourceTestLogPath)
    return text.length
  } catch {
    return 0
  }
}

export const readSourceTestLogSince = async (mark: number): Promise<string> => {
  try {
    const text = await readFile(sourceTestLogPath)
    if (!mark || mark <= 0) return text
    return text.length > mark ? text.slice(mark) : ''
  } catch {
    return ''
  }
}

const writeSourceTestLog = (msg: string) => {
  const time = new Date().toLocaleString()
  const line = `[TEST][probe] ${stripEmoji(msg)}`
  console.log(line)
  void appendFile(sourceTestLogPath, `\n----lx source test log----\n${time} LOG ${line}`)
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
