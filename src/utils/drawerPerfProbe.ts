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
  /** gaps index where the animation ended; everything after it is the tail window */
  splitIndex: number | null
  /** absolute time at which the tail window closes */
  tailUntil: number | null
  endDetail: Record<string, unknown> | null
}

const WINDOW_TIMEOUT_MS = 8000
const FRAME_BUDGET_FALLBACK_MS = 1000 / 60
const TAIL_MS = 300
const LONG_GAP_LIMIT = 8
/*
  Bump on every change to the fields printed below. A pasted log then says which
  probe produced it; without this, telling an old bundle's numbers from a new
  one's needs file mtimes and guesswork.
*/
const PROBE_VERSION = 3

const now = (): number => {
  const perf = (global as { performance?: { now?: () => number } }).performance
  return typeof perf?.now === 'function' ? perf.now() : Date.now()
}

const round = (v: number): number => Math.round(v * 10) / 10

let current: ProbeWindow | null = null

/*
  The device may run at 60, 90 or 120 Hz, so a fixed 16.6 ms budget mis-reports
  every faster panel as healthy. The budget is taken from the run itself: the
  median frame gap of the window. Buckets and the dropped-frame count are then
  expressed as multiples of that budget instead of absolute milliseconds.
*/
const median = (values: number[]): number => {
  if (!values.length) return FRAME_BUDGET_FALLBACK_MS
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const frameBudget = (gaps: number[]): number =>
  gaps.length >= 4 ? median(gaps) : FRAME_BUDGET_FALLBACK_MS

/*
  A window that only caught a couple of frames cannot describe jank: a single
  98 ms gap would be taken as the frame budget, the run would look like hz=14
  and every gap would land in the cheapest bucket. Such windows are reported
  with `valid: false` and null hz/budget so they never reach a comparison table.
  The raw `ms` / `frames` still show that the JS thread barely advanced.
*/
const MIN_VALID_FRAMES = 5

interface FrameStats {
  ms: number
  frames: number
  avgFps: number
  maxGap: number
  maxGapAt: number
  longGaps: Array<{ at: number; gap: number }>
  jank: Record<string, number>
  dropped: number
}

const frameStats = (gaps: number[], budget: number): FrameStats => {
  const jank: Record<string, number> = { '<=1x': 0, '1-1.5x': 0, '1.5-2.5x': 0, '>2.5x': 0 }
  const longGaps: Array<{ at: number; gap: number }> = []
  let ms = 0
  let maxGap = 0
  let maxGapAt = 0
  for (const gap of gaps) {
    ms += gap
    if (gap > maxGap) {
      maxGap = gap
      maxGapAt = ms
    }
    if (gap <= budget * 1.05) jank['<=1x'] += 1
    else if (gap <= budget * 1.5) jank['1-1.5x'] += 1
    else if (gap <= budget * 2.5) jank['1.5-2.5x'] += 1
    else jank['>2.5x'] += 1
    if (gap > budget * 1.5 && longGaps.length < LONG_GAP_LIMIT) {
      longGaps.push({ at: round(ms), gap: round(gap) })
    }
  }
  const expected = Math.max(1, Math.round(ms / budget))
  return {
    ms: round(ms),
    frames: gaps.length,
    avgFps: ms > 0 ? round((gaps.length / ms) * 1000) : 0,
    maxGap: round(maxGap),
    maxGapAt: round(maxGapAt),
    longGaps,
    jank,
    dropped: Math.max(0, expected - gaps.length),
  }
}

const stopLoop = (w: ProbeWindow): void => {
  if (w.raf != null) {
    cancelAnimationFrame(w.raf)
    w.raf = null
  }
}

interface Analysis {
  valid: boolean
  hz: number | null
  budget: number | null
  stats: FrameStats
}

const analyze = (gaps: number[]): Analysis => {
  const valid = gaps.length >= MIN_VALID_FRAMES
  const budget = frameBudget(gaps)
  return {
    valid,
    hz: valid ? round(1000 / budget) : null,
    budget: valid ? round(budget) : null,
    stats: frameStats(gaps, budget),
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

  const split = w.splitIndex ?? w.gaps.length
  const main = analyze(w.gaps.slice(0, split))
  const tail = split < w.gaps.length ? analyze(w.gaps.slice(split)) : null

  drawerLog('frame', `${w.phase} window_end(${reason})`, {
    v: PROBE_VERSION,
    valid: main.valid,
    hz: main.hz,
    budget: main.budget,
    ...main.stats,
    tail,
    layers: w.layers,
    layersNow: getActiveGaussianLayers(),
    renders: getRenderCounts(),
    ...w.endDetail,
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
  if (w.tailUntil != null && ts >= w.tailUntil) {
    closeWindow(w, 'end')
    return
  }
  w.raf = requestAnimationFrame(() => {
    tick(w)
  })
}

const drawerProbeBegin = (phase: DrawerProbePhase, detail?: Record<string, unknown>): void => {
  if (!__DEV__) return
  if (current) closeWindow(current, 'superseded', { supersededBy: phase })
  const ts = now()
  const layers = getActiveGaussianLayers()
  resetRenderProbe()
  drawerLog('start', `${phase} window_begin`, {
    v: PROBE_VERSION,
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
    splitIndex: null,
    tailUntil: null,
    endDetail: null,
  }
  current = w
  w.raf = requestAnimationFrame(() => {
    tick(w)
  })
}

const drawerProbeEnd = (phase: DrawerProbePhase, detail?: Record<string, unknown>): void => {
  if (!__DEV__) return
  const w = current
  if (!w) {
    drawerLog('frame', `${phase} window_end_without_begin (end before begin)`, detail)
    return
  }
  const merged = phase === w.phase ? detail : { ...detail, phaseMismatch: w.phase }
  if (w.tailUntil != null) {
    drawerLog('frame', `${phase} duplicate_window_end (tail open, ignored)`, merged)
    return
  }
  /*
    The animation ending is not the end of the cost: state written in the
    completion callback (`setSimple(false)`, clearing the shown page, remounting
    the settings page) lands on the very next frames, after the old window would
    already have closed. Keep sampling for TAIL_MS so that work is counted, and
    report it separately from the animation itself.
  */
  w.splitIndex = w.gaps.length
  w.tailUntil = now() + TAIL_MS
  w.endDetail = merged ?? null
  const main = analyze(w.gaps.slice(0, w.splitIndex))
  drawerLog('frame', `${phase} animation_end (tail window begins)`, {
    v: PROBE_VERSION,
    valid: main.valid,
    hz: main.hz,
    budget: main.budget,
    ...main.stats,
    tailMs: TAIL_MS,
    layers: w.layers,
    ...merged,
  })
}

export const drawerProbeMark = (msg: string, data?: Record<string, unknown>): void => {
  if (!__DEV__) return
  drawerLog('mark', msg, { layers: getActiveGaussianLayers(), renders: getRenderCounts(), ...data })
}

export const drawerProbeTransition = (
  active: boolean,
  detail?: Record<string, unknown>,
  phase: DrawerProbePhase = 'transition'
): void => {
  if (!__DEV__) return
  const layers = getActiveGaussianLayers()
  drawerLog('segment', `${phase} ${active ? 'start' : 'end'}`, {
    v: PROBE_VERSION,
    at: Math.round(now()),
    wall: Date.now(),
    layers,
    layerCount: layers.length,
    ...detail,
  })
  if (active) drawerProbeBegin(phase, detail)
  else drawerProbeEnd(phase, detail)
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
  drawerLog('blur', 'native_blur_state', {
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
  drawerLog('bg_pic', deduped ? 'same_value_blocked (not broadcast)' : 'new_value_broadcast', {
    pic,
  })
}

const renderCounts = new Map<string, number>()
export const getRenderCounts = (): Record<string, number> => {
  const out: Record<string, number> = {}
  renderCounts.forEach((v, k) => {
    out[k] = v
  })
  return out
}

export const renderProbe = (name: string): void => {
  if (!__DEV__) return
  const n = (renderCounts.get(name) ?? 0) + 1
  renderCounts.set(name, n)
  drawerLog('render', name, { n })
}
export const resetRenderProbe = (name?: string): void => {
  if (!__DEV__) return
  if (name === undefined) renderCounts.clear()
  else renderCounts.delete(name)
}
