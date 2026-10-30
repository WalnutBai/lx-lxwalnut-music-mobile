// 抽屉开合性能探针（测量域，唯一用途：出数）
//
// 为什么单独建文件而不塞进 `webPlayerLog.ts`：
// 日志通道（`drawerLog`）只负责「打一行字」，而这里要**维护一段统计窗口**（起帧、采帧、
// 收口、超时自愈）。前者是纯函数，后者有状态；混在一起会让 `webPlayerLog.ts` 从 55 行的
// 纯日志通道变成有副作用的模块。
//
// 调用约定（由抽屉方在三个互斥段落的起止各调一次，见 `memory/域-测量.md`）：
//   drawerProbeBegin('open')   → 动画真正开始的那一帧（openDrawer 里 rAF 之后，不是之前）
//   drawerProbeEnd('open')     → 动画结束回调（finished=true）或被打断处
// 之所以要求「开始」打在动画启动帧而不是 `openDrawer()` 入口：入口到动画启动之间隔着两帧
// rAF 预热（见 `DrawerLayoutFixed.tsx` 里 openDrawer 的注释），那段属于纹理构建，不该算进
// 动画帧率；但那段耗时由 `prepMs` 单独记，因为它恰恰是「点了没反应」的那一段。
//
// ⚠️ 本探针只测 JS 侧帧节拍与在场高斯层清单，**测不到 RenderThread/GPU 成本**
// （`DrawerLayoutFixed.tsx` 样式注释里 2026-09-24 的结论：JS 满帧、rAF 掉帧 0 但仍卡）。
// 真正的单帧代价必须靠 `dumpsys gfxinfo`，见 `memory/域-测量.md` 取证方案。
import { drawerLog, getActiveGaussianLayers } from '@/utils/webPlayerLog'

export type DrawerProbePhase =
  | 'open'
  | 'close'
  | 'settleOpen'
  | 'edgeGesture'
  | 'drawerGesture'
  /** 抽屉 reportTransition 的边沿口（相位未知，由测试流程保证单一相位，见 域-测量.md §4） */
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

// 兜底：`end` 漏调（动画被系统打断、回调不执行）时不让 rAF 循环永久跑下去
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

/**
 * 标记「危险段」开始。同一时刻只允许一个窗口：抽屉快开快关时上一窗未完就来了新窗，
 * 说明有一次过渡被打断 —— 这本身是结论（打印时不当作错误，`reason: 'superseded'`）。
 */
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

/** 收口。`phase` 与当前窗口不符时照常收口，但把不符记进日志（接线点写错的信号）。 */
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

/** 打点但不进统计窗口：用于「点了到动画启动」之间的预热段、以及被放弃的过渡。 */
export const drawerProbeMark = (msg: string, data?: Record<string, unknown>): void => {
  if (!__DEV__) return
  drawerLog('打点', msg, { layers: getActiveGaussianLayers(), ...data })
}

/**
 * 开合边沿口（主入口）——挂在 `DrawerLayoutFixed` 的 `reportTransition(active)` 里。
 *
 * 为什么只收一个 boolean、不带 phase：`reportTransition` 是开/关/拖拽/回弹四类过渡的**唯一收口**，
 * 抽屉内部已在那里做过去重（重复 `true` 不会到这里），一处接入即覆盖全部。
 * 相位不在这里推断，改由**测试流程**保证：一次只跑一种操作（只开合 / 只拖拽），
 * 窗口序列的奇偶即相位；M1/M2 用「开→停 1s→关→停 1s」的纯净序列，M5 用「只按住拖」，
 * 于是每个窗口的相位是确定的。这样插入点只有一行，不改抽屉的任何逻辑。
 *
 * `false` 边沿同时也是一次**出口完整性自检**：若开窗后迟迟等不到 `false`，
 * 收口会以 `timeout` 结束 —— 那就说明「三重收敛」漏了一条，比帧数更严重。
 */
export const drawerProbeTransition = (
  active: boolean,
  detail?: Record<string, unknown>
): void => {
  if (!__DEV__) return
  if (active) drawerProbeBegin('transition', detail)
  else drawerProbeEnd('transition', detail)
}

/**
 * 原生模糊状态回调的消费端（`BlurBackdropView` 的 `onBlurStateChange`）。
 *
 * 为什么需要它：`freezeBlur` 是否真的在复用帧，JS 侧唯一可见证据就是这个事件
 * （原生把 `state / api / algorithm / radiusDp / radiusPx` 塞进事件体，
 * 见 `BlurBackdropViewManager.java` 的 `sendEvent`）。而此前全仓唯一消费点是
 * `GradientBackground.tsx` 里的 `onBlurStateChange={() => {}}` —— **空函数**，
 * 等于原生每帧都在广播、JS 侧全丢。没有这个消费端，M3（冻结是否生效）无法判读，
 * 只能靠肉眼，那就不叫实测。
 *
 * 判读口径（不是「有没有报」，而是「报的东西变没变」）：
 * - 开合期间连续多帧 `state` 不变、`algorithm` 不变 ⇒ 复用生效；
 * - 若开合期间仍在逐帧上报且 `algorithm` 带重算标记 ⇒ 复用没生效，回到全量路径。
 */
export const blurStateProbe = (event: {
  nativeEvent?: {
    state?: unknown
    api?: unknown
    algorithm?: unknown
    radiusDp?: unknown
    radiusPx?: unknown
    /** 重算累计计数（底座按 Chief 方案新增）；未落地前恒为 undefined，打印成空即可 */
    drawCount?: unknown
    /** true = 复用上一帧结果，false = 真的重算了一帧 */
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

/**
 * 广播去噪计数（M9）——给 `setBgPic` 的等值早退做前后对比。
 *
 * 为什么需要单独计数：早退本身在代码上是显然的（`if (state.bgPic === pic) return`），
 * 但**它有没有实际被命中**代码看不出来 —— 取决于调用方是否真的会用同一个值连报两次
 * （`theme.dynamicBg` 连开关两次、配置批量写回、同图 prefetch 回调多次）。
 * 没人命中 ⇒ 这行改动等于没改；命中 N 次 ⇒ 就是挡掉了 N 次全树唤醒。只有运行能回答。
 *
 * 口径：这不是帧率指标，是**广播次数**指标。别把它记进提速账（群规第 9 条）。
 */
export const bgPicProbe = (pic: string | null, deduped: boolean): void => {
  if (!__DEV__) return
  drawerLog('背景图', deduped ? '同值被挡（未广播）' : '新值广播', { pic })
}

/**
 * 重渲染计数（M10）——给「切歌是否打醒抽屉整树」出数。
 *
 * 为什么不能用 JS 帧直方图代替（这条必须说清，否则又会拿错数据下结论）：
 * 一次 React 重渲染如果耗时远小于一帧预算，它**根本不会出现在帧间隔直方图里**——
 * 直方图只吃「两个 rAF 之间超过 16.7ms 的间隔」。所以「切歌时抽屉抖一下」这件事，
 * 帧数据大概率显示为零；能回答它的只有**渲染次数**（切歌一次，根组件渲染几次）。
 *
 * 用法：消费方在自己组件体顶部调一行 `renderProbe('drawer-root')`，
 * 日志里看切歌前后的计数增量。`before` 若已错过（改动已落盘）就写「无实测数据」，
 * 不要拿推导补：`after` 的增量本身就能证明 memo 是否守住（1 次 = 守住，>1 = 击穿）。
 */
const renderCounts = new Map<string, number>()
export const renderProbe = (name: string): void => {
  if (!__DEV__) return
  const n = (renderCounts.get(name) ?? 0) + 1
  renderCounts.set(name, n)
  drawerLog('渲染', name, { n })
}
/** 把计数清零，便于「切歌一次」的前后差值读数；不传则清全部 */
export const resetRenderProbe = (name?: string): void => {
  if (!__DEV__) return
  if (name === undefined) renderCounts.clear()
  else renderCounts.delete(name)
}
