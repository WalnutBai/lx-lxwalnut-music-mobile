//
//
//
import { drawerLog, getActiveGaussianLayers } from '@/utils/webPlayerLog'

export type DrawerProbePhase =
  | 'open'
  | 'close'
  | 'settleOpen'
  | 'edgeGesture'
  | 'drawerGesture'
  | 'transition'

interface ProbeWindow {
  phase: DrawerProbePhase
  wallStart: number
  startedAt: number
  lastFrameAt: number
  frames: number
  gaps: number[]
  layers: string[]
  raf: number | null
  closed: boolean
}

const WINDOW_TIMEOUT_MS = 8000
const FRAME_BUDGET_MS = 1000 / 60

const now = (): number => {
  const perf = (global as { performance?: { now?: () => number } }).performance
  return typeof perf?.now === 'function' ? perf.now() : Date.now()
}

const round = (v: number): number => Math.round(v * 10) / 10

let current: ProbeWindow | null = null

const histogram = (gaps: number[]): Record<string, number> => {
  const buckets: Record<string, number> = { '<=18': 0, '18-25': 0, '25-35': 0, '>35': 0 }
  for (const gap of gaps) {
    if (gap <= 18) buckets['<=18'] += 1
    else if (gap <= 25) buckets['18-25'] += 1
    else if (gap <= 35) buckets['25-35'] += 1
    else buckets['>35'] += 1
  }
  return buckets
}

const stopLoop = (w: ProbeWindow): void => {
  if (w.raf != null) {
    cancelAnimationFrame(w.raf)
    w.raf = null
  }
}

const closeWindow = (
  w: ProbeWindow,
  reason: 'end' | 'timeout' | 'superseded',
  detail?: Record<string, unknown>
): void => {
  if (w.closed) return
  w.closed = true
  stopLoop(w)
  if (current === w) current = null

  const elapsed = now() - w.startedAt
  const gaps = w.gaps
  const maxGap = gaps.length ? Math.max(...gaps) : 0
  const expectedFrames = Math.max(1, Math.round(elapsed / FRAME_BUDGET_MS))
  const dropped = expectedFrames - w.frames

  drawerLog('帧', `${w.phase} 收口(${reason})`, {
    ms: round(elapsed),
    frames: w.frames,
    avgFps: elapsed > 0 ? round((w.frames / elapsed) * 1000) : 0,
    maxGap: round(maxGap),
    jank: histogram(gaps),
    dropped: dropped > 0 ? dropped : 0,
    layers: w.layers,
    layersNow: getActiveGaussianLayers(),
    ...detail,
  })
}

const tick = (w: ProbeWindow): void => {
  if (w.closed) return
  const ts = now()
  w.gaps.push(ts - w.lastFrameAt)
  w.lastFrameAt = ts
  w.frames += 1
  if (ts - w.startedAt > WINDOW_TIMEOUT_MS) {
    closeWindow(w, 'timeout')
    return
  }
  w.raf = requestAnimationFrame(() => {
    tick(w)
  })
}

export const drawerProbeBegin = (
  phase: DrawerProbePhase,
  detail?: Record<string, unknown>
): void => {
  if (!__DEV__) return
  if (current) closeWindow(current, 'superseded', { supersededBy: phase })
  const ts = now()
  const layers = getActiveGaussianLayers()
  drawerLog('起', `${phase} 开始`, {
    layers,
    layerCount: layers.length,
    ...detail,
  })
  const w: ProbeWindow = {
    phase,
    wallStart: Date.now(),
    startedAt: ts,
    lastFrameAt: ts,
    frames: 0,
    gaps: [],
    layers,
    raf: null,
    closed: false,
  }
  current = w
  w.raf = requestAnimationFrame(() => {
    tick(w)
  })
}

export const drawerProbeEnd = (
  phase: DrawerProbePhase,
  detail?: Record<string, unknown>
): void => {
  if (!__DEV__) return
  const w = current
  if (!w) {
    drawerLog('帧', `${phase} 收口缺少开窗（end 先于 begin）`, detail)
    return
  }
  closeWindow(w, 'end', phase === w.phase ? detail : { ...detail, phaseMismatch: w.phase })
}

export const drawerProbeMark = (msg: string, data?: Record<string, unknown>): void => {
  if (!__DEV__) return
  drawerLog('打点', msg, { layers: getActiveGaussianLayers(), ...data })
}

export const drawerProbeTransition = (
  active: boolean,
  detail?: Record<string, unknown>
): void => {
  if (!__DEV__) return
  if (active) drawerProbeBegin('transition', detail)
  else drawerProbeEnd('transition', detail)
}

export const blurStateProbe = (event: {
  nativeEvent?: {
    state?: unknown
    api?: unknown
    algorithm?: unknown
    radiusDp?: unknown
    radiusPx?: unknown
    drawCount?: unknown
    reused?: unknown
  }
}): void => {
  if (!__DEV__) return
  const e = event?.nativeEvent
  drawerLog('模糊', '原生模糊状态', {
    state: e?.state,
    api: e?.api,
    algorithm: e?.algorithm,
    radiusDp: e?.radiusDp,
    radiusPx: e?.radiusPx,
    drawCount: e?.drawCount,
    reused: e?.reused,
  })
}

export const bgPicProbe = (pic: string | null, deduped: boolean): void => {
  if (!__DEV__) return
  drawerLog('背景图', deduped ? '同值被挡（未广播）' : '新值广播', { pic })
}

const renderCounts = new Map<string, number>()
export const renderProbe = (name: string): void => {
  if (!__DEV__) return
  const n = (renderCounts.get(name) ?? 0) + 1
  renderCounts.set(name, n)
  drawerLog('渲染', name, { n })
}
export const resetRenderProbe = (name?: string): void => {
  if (!__DEV__) return
  if (name === undefined) renderCounts.clear()
  else renderCounts.delete(name)
}
