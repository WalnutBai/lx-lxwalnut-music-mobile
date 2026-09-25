/**
 * JS 线程卡死取证：Hermes 采样剖析器自动抓取。
 *
 * 同步阻塞发生时被阻塞的线程无法打日志，日志只能看到卡死的空窗；
 * 只有采样剖析器能看到卡死窗口内部正在执行的函数。
 *
 * 实现走原生桥（JankProfilerModule）：HermesRuntime::enableSamplingProfiler
 * 为静态方法，作用于进程内 Hermes runtime；dump 输出 Hermes trace JSON
 * （traceEvents/samples/stackFrames），不是 Chrome .cpuprofile。
 * 注意 RN 0.73 的 libhermes 并未暴露 HermesInternal.startJSProfiler/stopJSProfiler，
 * 所以不能用 JS 侧接口。
 *
 * 输出时机：心跳在卡死结束后的第一拍立即停采样并输出热点（不等窗口 settle），
 * 保证取证行落在任何日志导出窗口内——取链 8s 超时/失败策略可能把窗口 settle
 * 拖到很久之后。健康窗口保持静默（正常情况不显示日志）。仅 debug 生效。
 */
import { NativeModules } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import { diagLog } from './jankMonitor'
import { temporaryDirectoryPath, writeFile } from './fs'

const PROFILE_PATH = temporaryDirectoryPath + '/jank_capture.cpuprofile'
const HEARTBEAT_MS = 100
const STALL_THRESHOLD_MS = 500
const WINDOW_HARD_CAP_MS = 20_000
const HOT_ROWS = 12

let seq = 0
let availabilityLogged = false
let stallLagMs = 0
let lastBeat = 0
let windowArmedAtMs = 0
let captured = false
let beatTimer: number | null = null
let capTimer: number | null = null

type JankProfilerNative = {
  start: () => Promise<boolean>
  stop: () => Promise<string | null>
}

const nativeProfiler = (): JankProfilerNative | null =>
  (NativeModules as unknown as { JankProfiler?: JankProfilerNative }).JankProfiler ?? null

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

const captureStall = async (tag: string) => {
  const native = nativeProfiler()
  if (!native) return
  const windowMs = windowArmedAtMs > 0 ? Date.now() - windowArmedAtMs : 0
  let raw: string | null = null
  try {
    raw = await native.stop()
  } catch (err) {
    diagLog('JPROF', 'stop failed', err instanceof Error ? err.message : String(err))
    return
  }
  if (!raw) return
  diagLog('JPROF', 'stall captured', `window=${tag}`, `maxBeatLag=${stallLagMs}ms`)
  await analyzeProfile(tag, raw, windowMs)
}

export const armJankProfiler = (tag: string): JankProfilerToken => {
  const token: JankProfilerToken = { seq: ++seq }
  if (!__DEV__) return token

  const native = nativeProfiler()
  if (!native) {
    if (!availabilityLogged) {
      availabilityLogged = true
      diagLog('JPROF', 'native profiler absent')
    }
    return token
  }
  // 采样器开着也无害：Java 侧幂等，重叠窗口共用同一次采样。
  // 取证在卡死检测时完成；窗口正常结束时由 settle 停采样。
  void native.start().then((ok) => {
    if (!ok && !availabilityLogged) {
      availabilityLogged = true
      diagLog('JPROF', 'native profiler start failed')
    }
  })

  lastBeat = Date.now()
  windowArmedAtMs = lastBeat
  stallLagMs = 0
  captured = false
  beatTimer = BackgroundTimer.setInterval(() => {
    const now = Date.now()
    const lag = now - lastBeat
    lastBeat = now
    if (lag <= STALL_THRESHOLD_MS) {
      if (lag > stallLagMs) stallLagMs = lag
      return
    }
    if (lag > stallLagMs) stallLagMs = lag
    if (captured) return
    captured = true
    void captureStall(tag)
  }, HEARTBEAT_MS)
  capTimer = BackgroundTimer.setTimeout(() => {
    void settleJankProfiler(tag, token)
  }, WINDOW_HARD_CAP_MS)
  return token
}

type HermesStackFrame = {
  name?: string
  functionName?: string
  url?: string
  line?: string | number
  parent?: number | string
}
// Hermes trace 官方格式：samples[i] = { ts, weight, sf }，sf 指向 stackFrames 的
// 叶子栈帧 id，栈帧经 parent 字段成链；ts/weight/line 在 JSON 里是字符串。
type HermesProfileShape = {
  samples?: Array<{ ts?: string | number; weight?: string | number; sf?: number | string }>
  stackFrames?: Record<string, HermesStackFrame>
}

const analyzeProfile = async (tag: string, raw: string, windowMs: number) => {
  try {
    await writeFile(PROFILE_PATH, raw)
    diagLog('JPROF', 'profile saved', PROFILE_PATH)
  } catch (err) {
    diagLog('JPROF', 'profile save failed', err instanceof Error ? err.message : String(err))
  }

  let profile: HermesProfileShape | null = null
  try {
    profile = JSON.parse(raw) as HermesProfileShape
  } catch {}
  const frames = profile?.stackFrames
  const samplesField = profile?.samples
  if (!frames || typeof frames !== 'object' || !Array.isArray(samplesField)) {
    diagLog('JPROF', 'unexpected profile format', profile ? Object.keys(profile).join(',') : 'unparsable')
    return
  }

  const leafSeq: Array<{ frame: number; time: number }> = []
  for (const s of samplesField) {
    if (s && s.sf != null) {
      leafSeq.push({ frame: Number(s.sf), time: Number(s.ts ?? 0) })
    }
  }
  if (!leafSeq.length) {
    diagLog('JPROF', 'empty samples')
    return
  }
  leafSeq.sort((a, b) => a.time - b.time)

  // ts 的单位未知（可能为微秒），用窗口真实时长换算：tsPerMs = ts跨度 / 真实窗口ms。
  // 卡死尾部 = maxBeatLag 的 1.5 倍真实时长，换算成 ts 后过滤，
  // 避免窗口内健康时间的样本稀释热点。
  const lastTime = leafSeq[leafSeq.length - 1].time
  const firstTime = leafSeq[0].time
  const span = lastTime - firstTime
  const tsPerMs = windowMs > 0 && span > 0 ? span / windowMs : 0
  const tailFrom = tsPerMs > 0 ? lastTime - Math.max(stallLagMs, 500) * 1.5 * tsPerMs : firstTime
  const tail = leafSeq.filter((s) => s.time >= tailFrom)
  if (!tail.length) {
    diagLog('JPROF', 'empty tail samples', `maxBeatLag=${stallLagMs}ms`)
    return
  }

  const selfCount = new Map<number, number>()
  for (const s of tail) selfCount.set(s.frame, (selfCount.get(s.frame) ?? 0) + 1)
  const total = tail.length
  const msPerSample = windowMs > 0 ? windowMs / leafSeq.length : 0

  const label = (frameId: number) => {
    const info = frames[String(frameId)] ?? {}
    const name = info.name ?? info.functionName ?? '<unknown>'
    const file = String(info.url ?? '').split('/').pop() ?? ''
    const line = info.line != null && Number(info.line) > 0 ? `:${Number(info.line)}` : ''
    return `${name} ${file}${line}`
  }
  const path = (frameId: number) => {
    const chain: string[] = []
    let cur: number | string | undefined = frameId
    for (let i = 0; i < 8 && cur != null; i++) {
      const info: HermesStackFrame | undefined = frames[String(cur)]
      if (!info) break
      chain.push(info.name ?? info.functionName ?? '<unknown>')
      cur = info.parent
    }
    return chain.join(' <- ')
  }

  const rows = Array.from(selfCount.entries())
    .map(([frameId, count]) => ({ frameId, count, ms: count * msPerSample, ratio: count / total }))
    .sort((a, b) => b.count - a.count)
    .slice(0, HOT_ROWS)

  diagLog(
    'JPROF',
    `stall evidence window=${tag}`,
    `tail=${total} samples`,
    `maxBeatLag=${stallLagMs}ms`
  )
  rows.forEach((row, index) => {
    diagLog(
      'JPROF',
      `hot${index + 1}`,
      `${row.ms.toFixed(0)}ms`,
      `${(row.ratio * 100).toFixed(1)}pct`,
      label(row.frameId)
    )
  })
  if (rows.length) {
    diagLog('JPROF', 'hot1 path', path(rows[0].frameId))
  }
}

export const settleJankProfiler = async (
  tag: string,
  token: JankProfilerToken | null
): Promise<void> => {
  if (!token || token.seq !== seq) return
  seq++
  clearTimers()
  if (!__DEV__) return
  if (captured) return

  const native = nativeProfiler()
  if (!native) return
  // 健康窗口：这里只需停采样，取证永远由卡死检测拍（captureStall）负责。
  try {
    await native.stop()
  } catch (err) {
    diagLog('JPROF', 'stop failed', err instanceof Error ? err.message : String(err))
  }
}
