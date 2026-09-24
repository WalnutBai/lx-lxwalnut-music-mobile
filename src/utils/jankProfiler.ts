/**
 * JS 线程卡死取证：Hermes 采样剖析器自动抓取。
 *
 * 同步阻塞发生时被阻塞的线程无法打日志，日志只能看到卡死的空窗；
 * 只有采样剖析器能看到卡死窗口内部正在执行的函数。
 *
 * 用法：在可疑异步窗口起点 armJankProfiler(tag)，窗口 settle 时
 * settleJankProfiler(tag, token)。窗口内若心跳检测到 JS 线程停顿，
 * 则停剖析器并输出按自耗时排序的热点函数 [JPROF] 行，同时把原始
 * profile 写入 CacheDir/jank_capture.cpuprofile 供离线深挖。
 * 健康窗口保持静默（正常情况不显示日志）。
 */
import BackgroundTimer from 'react-native-background-timer'
import { diagLog } from './jankMonitor'
import { temporaryDirectoryPath, writeFile } from './fs'

const PROFILE_PATH = temporaryDirectoryPath + '/jank_capture.cpuprofile'
const HEARTBEAT_MS = 100
const STALL_THRESHOLD_MS = 500
const WINDOW_HARD_CAP_MS = 20_000
const HOT_ROWS = 12

let seq = 0
let armed = false
let stallSeen = false
let stallLagMs = 0
let lastBeat = 0
let beatTimer: number | null = null
let capTimer: number | null = null
let availabilityLogged = false

type HermesInternalLike = {
  startJSProfiler?: () => unknown
  stopJSProfiler?: () => string | Promise<string>
}

const getHermesInternal = (): HermesInternalLike | null =>
  (global as unknown as { HermesInternal?: HermesInternalLike }).HermesInternal ?? null

const clearTimers = () => {
  if (beatTimer != null) {
    BackgroundTimer.clearInterval(beatTimer)
    beatTimer = null
  }
  if (capTimer != null) {
    BackgroundTimer.clearTimeout(capTimer)
    capTimer = null
  }
}

export interface JankProfilerToken {
  seq: number
}

export const armJankProfiler = (tag: string): JankProfilerToken => {
  const token: JankProfilerToken = { seq: ++seq }
  const hermes = getHermesInternal()
  const usable =
    typeof hermes?.startJSProfiler === 'function' &&
    typeof hermes?.stopJSProfiler === 'function'
  if (!usable) {
    if (!availabilityLogged) {
      availabilityLogged = true
      diagLog(
        'JPROF',
        'hermes profiler unavailable',
        typeof hermes?.startJSProfiler,
        typeof hermes?.stopJSProfiler
      )
    }
    return token
  }
  if (armed) {
    // 上一个窗口被新窗口覆盖：丢弃旧 profile，重新启动采样。
    clearTimers()
    try {
      void hermes!.stopJSProfiler!()
    } catch {}
  }
  try {
    hermes!.startJSProfiler!()
  } catch (err) {
    diagLog('JPROF', 'start failed', err instanceof Error ? err.message : String(err))
    return token
  }
  armed = true
  stallSeen = false
  stallLagMs = 0
  lastBeat = Date.now()
  beatTimer = BackgroundTimer.setInterval(() => {
    const now = Date.now()
    const lag = now - lastBeat
    if (lag > stallLagMs) stallLagMs = lag
    if (lag > STALL_THRESHOLD_MS) stallSeen = true
    lastBeat = now
  }, HEARTBEAT_MS)
  capTimer = BackgroundTimer.setTimeout(() => {
    void settleJankProfiler(tag, token)
  }, WINDOW_HARD_CAP_MS)
  return token
}

type ProfileNode = { id: number; callFrame?: { functionName?: string; url?: string; lineNumber?: number } }
type ProfileShape = {
  nodes?: ProfileNode[]
  samples?: number[]
  timeDeltas?: number[]
}

const analyzeProfile = async (tag: string, raw: string) => {
  try {
    await writeFile(PROFILE_PATH, raw)
    diagLog('JPROF', 'profile saved', PROFILE_PATH)
  } catch (err) {
    diagLog('JPROF', 'profile save failed', err instanceof Error ? err.message : String(err))
  }

  let profile: ProfileShape | null = null
  try {
    profile = JSON.parse(raw) as ProfileShape
  } catch {}
  const samples = profile?.samples
  const nodes = profile?.nodes
  if (!Array.isArray(samples) || !Array.isArray(nodes)) {
    diagLog('JPROF', 'unexpected profile format', profile ? Object.keys(profile).join(',') : 'unparsable')
    return
  }

  const nodeById = new Map<number, NonNullable<ProfileNode['callFrame']>>()
  for (const node of nodes) {
    nodeById.set(node.id, node.callFrame ?? {})
  }
  const deltas = Array.isArray(profile?.timeDeltas) ? profile!.timeDeltas! : []
  const selfUs = new Map<number, number>()
  let totalUs = 0
  for (let i = 0; i < samples.length; i++) {
    const delta = deltas[i] ?? 0
    if (delta <= 0) continue
    totalUs += delta
    selfUs.set(samples[i], (selfUs.get(samples[i]) ?? 0) + delta)
  }
  if (totalUs <= 0) {
    diagLog('JPROF', 'empty samples', `count=${samples.length}`)
    return
  }

  const rows = Array.from(selfUs.entries())
    .map(([id, us]) => {
      const cf = nodeById.get(id) ?? {}
      const file = String(cf.url ?? '').split('/').pop() ?? ''
      const line = typeof cf.lineNumber === 'number' && cf.lineNumber >= 0 ? `:${cf.lineNumber + 1}` : ''
      const name = cf.functionName || '<anonymous>'
      return { us, label: `${name} ${file}${line}` }
    })
    .sort((a, b) => b.us - a.us)
    .slice(0, HOT_ROWS)

  diagLog(
    'JPROF',
    `stall evidence window=${tag}`,
    `sampled=${(totalUs / 1000).toFixed(0)}ms`,
    `maxBeatLag=${stallLagMs}ms`
  )
  rows.forEach((row, index) => {
    diagLog(
      'JPROF',
      `hot${index + 1}`,
      `${(row.us / 1000).toFixed(0)}ms`,
      `${((row.us / totalUs) * 100).toFixed(1)}pct`,
      row.label
    )
  })
}

export const settleJankProfiler = async (
  tag: string,
  token: JankProfilerToken | null
): Promise<void> => {
  if (!token || token.seq !== seq) return
  seq++
  clearTimers()
  if (!armed) return
  armed = false

  const hermes = getHermesInternal()
  if (typeof hermes?.stopJSProfiler !== 'function') return
  let raw: string
  try {
    raw = await Promise.resolve(hermes.stopJSProfiler())
  } catch (err) {
    diagLog('JPROF', 'stop failed', err instanceof Error ? err.message : String(err))
    return
  }
  // 健康窗口静默：既不写文件也不打日志。
  if (!stallSeen) return
  diagLog('JPROF', 'stall captured', `window=${tag}`, `maxBeatLag=${stallLagMs}ms`, `bytes=${raw.length}`)
  await analyzeProfile(tag, raw)
}
