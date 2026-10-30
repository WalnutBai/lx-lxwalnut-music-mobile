/**
 * 本地曲库「捏合换档」状态机 —— 下游 `ui/home/LibraryPinchState.kt`（332 行）的纯逻辑移植。
 *
 * ## ⚠️ 当前状态：**未被任何模块引用，功能未接线**（2026-10-30 18:57 核实）
 * Metro 实际下发图里 `libraryPinch` 命中 **0 次**（同一次取样 `LibraryDrawer` = 12）。
 * 手势没有任何地方实例化这个状态机 ⇒ **「双指捏合换档」在界面上不存在**，
 * 面板上也**没有**四档切换按钮（`Views/LocalMusic` 只有自带的网格/列表两态）。
 * 接线前提与 `libraryLayout.ts` 相同：先在数据域把列表渲染扩成四档。
 *
 * ## 先把话说准：改的是「档位」，不是缩放
 * 手指捏合改的是 `libraryLayout` 的四档（GRID / DETAILS / MULTI_ROW / LIST，见 `libraryLayout.ts`）。
 * 全程没有「连续缩放比例」作用在内容上；只有**越界**时才有 `0.9105 ~ 1.0895` 的临时过拉
 * （`LibraryPinchState.kt:294-324`），松手 350ms 回弹。谁把它当 zoom 实现，画面就会「一边缩一边换列数」。
 *
 * ## 下游对应关系
 * - 常量：`LibraryPinchState.kt:23-27`（提交/回滚各 500ms、越界回弹 350ms、速度阈值 500dp/s、位移阈值 0.3）
 * - `beginPinch` / `updatePinch` / `finishPinch` / `cancelPinch` / `onExternalLayout`：`:70-151`
 * - 过渡动画时长与缓动：`:163-205`（有速度→线性，无速度→余弦；时长按「剩余距离 / 速度」重算，夹 100..500ms）
 * - 越界：`:219-254`、`:294-324`
 *
 * ## 为什么单独成文件
 * 页面骨架（双层 Tab / 推挤抽屉）还没定，但这套状态机两种骨架都一样用。
 * 它不含任何 UI：动画节奏以 `pinchAnimationPlan()` 的形式**返回给调用点**，
 * 调用点用 `Animated` / reanimated 的 `withTiming` 去跑，这一层不依赖任何动画库。
 */

import { LIBRARY_LAYOUT, libraryLayoutForOrder, libraryLayoutOrder } from './libraryLayout'

/** 提交（换档成功）基准时长，`LibraryPinchState.kt:23` */
export const LAYOUT_COMMIT_DURATION_MS = 500
/** 回滚（放弃换档）基准时长，`:24` */
export const LAYOUT_ROLLBACK_DURATION_MS = 500
/** 越界过拉回弹时长，`:25` */
export const ELASTIC_REBOUND_DURATION_MS = 350
/** 速度阈值（dp/s）：超过它按方向判定，否则按位移进度判定，`:26`、`:113-118` */
export const VELOCITY_THRESHOLD_DP = 500
/** 位移阈值：`transitionProgress > 0.3` 即提交，`:27`、`:117` */
export const POSITION_THRESHOLD = 0.3

export interface LibraryPinchSnapshot {
  /** 已落定的档位：渲染以它为准 */
  currentLayout: number
  /** 过渡源档位 */
  sourceLayout: number
  /** 过渡目标档位 */
  targetLayout: number
  /** 0..1 过渡进度 */
  transitionProgress: number
  /** 过渡中手指反向过拉时的临时缩放（1 附近） */
  transitionScaleFactor: number
  /** 越界过拉缩放（1 附近，0.9105~1.0895） */
  boundaryElasticScale: number
  isTransitioning: boolean
  isPinching: boolean
}

export interface PinchAnimationPlan {
  /** 起点进度（0..1） */
  from: number
  /** 终点进度：提交=1，回滚=0 */
  to: number
  /** 时长（ms） */
  durationMs: number
  /** 缓动：给了速度用线性，没给速度用余弦（`:196-197`） */
  easing: 'linear' | 'cosine'
}

/**
 * 状态机本体。用法（配合 pointer 事件）：
 * ```ts
 * const pinch = new LibraryPinchState(layout, () => setSnapshot(pinch.getSnapshot()))
 * pinch.beginPinch(x, y)                 // 两指按下
 * pinch.updatePinch(delta, velocityDp)   // 每帧：delta = 当前两指距/起始距 - 1
 * const committed = pinch.finishPinch(velocityDp)   // 松手
 * const plan = pinch.pinchAnimationPlan(committed)  // 交给调用点跑动画
 * ```
 */
export class LibraryPinchState {
  private snapshot: LibraryPinchSnapshot
  private focalX = 0
  private focalY = 0
  private previousRawDelta = 0
  private logicalProgress = 0
  private boundaryRawOverPull = 0
  private boundaryReboundFrom = 1
  private boundaryAnimationGeneration = 0
  private readonly onChange?: (snapshot: LibraryPinchSnapshot) => void

  constructor(initialLayout: number, onChange?: (snapshot: LibraryPinchSnapshot) => void) {
    this.onChange = onChange
    this.snapshot = {
      currentLayout: initialLayout,
      sourceLayout: initialLayout,
      targetLayout: initialLayout,
      transitionProgress: 1,
      transitionScaleFactor: 1,
      boundaryElasticScale: 1,
      isTransitioning: false,
      isPinching: false,
    }
  }

  getSnapshot(): LibraryPinchSnapshot {
    return this.snapshot
  }

  /** 捏合焦点（屏幕坐标）。换档时按它反算「手指下是哪一首歌」，见页面层。 */
  getFocal(): { x: number; y: number } {
    return { x: this.focalX, y: this.focalY }
  }

  /** 过渡目标是否「更密」（走向封面网格）—— 决定捏合方向的正负号，`:66-68` */
  get isZoomInTransition(): boolean {
    return libraryLayoutOrder(this.snapshot.targetLayout) > libraryLayoutOrder(this.snapshot.sourceLayout)
  }

  beginPinch(x = 0, y = 0): void {
    this.boundaryAnimationGeneration += 1
    this.focalX = x
    this.focalY = y
    this.previousRawDelta = 0
    this.logicalProgress = this.snapshot.isTransitioning ? this.snapshot.transitionProgress : 0
    this.patch({ isPinching: true })
  }

  /**
   * 每帧调用。
   * @param rawDelta 累积捏合比例减一：张开为正（走向封面网格），闭合为负（走向列表），`LibraryPinchState.kt:78-82`
   * @param velocityDp 当前捏合速度（dp/s）
   */
  updatePinch(rawDelta: number, velocityDp: number): void {
    const frameDelta = rawDelta - this.previousRawDelta
    this.previousRawDelta = rawDelta
    if (Math.abs(frameDelta) < 0.000001) return

    const towardGrid = frameDelta > 0
    if (!this.snapshot.isTransitioning) {
      const target = this.nextLayout(towardGrid)
      if (target == null) {
        // 已经到最密 / 最散：不换档，只给越界手感（`:88-93`）
        this.updateBoundaryElastic(rawDelta)
        return
      }
      this.beginTransition(target)
      this.logicalProgress = 0
    }

    // 反向即回滚，不重开（`:97-104`）
    this.logicalProgress += this.isZoomInTransition ? -frameDelta : frameDelta
    const progress = clamp01(this.logicalProgress)
    this.patch({
      transitionProgress: progress,
      transitionScaleFactor: elasticScale(this.logicalProgress, this.isZoomInTransition),
    })
  }

  /**
   * 松手。返回是否提交换档；调用点拿返回值再问 `pinchAnimationPlan()`。
   * 判定规则（`:107-124`）：速度 ≥500dp/s 看方向；否则 `progress > 0.3`。
   */
  finishPinch(velocityDp: number): boolean {
    this.patch({ isPinching: false })
    if (!this.snapshot.isTransitioning) {
      this.animateBoundaryBack()
      return false
    }
    const confirm =
      Math.abs(velocityDp) >= VELOCITY_THRESHOLD_DP
        ? velocityDp > 0 !== this.isZoomInTransition
        : this.snapshot.transitionProgress > POSITION_THRESHOLD
    // 提交时进度要落定到目标档位；回滚时回到源档位（`:207-217`）
    const finalLayout = confirm ? this.snapshot.targetLayout : this.snapshot.sourceLayout
    this.patch({
      currentLayout: finalLayout,
      sourceLayout: finalLayout,
      targetLayout: finalLayout,
      transitionProgress: 1,
      transitionScaleFactor: 1,
      boundaryElasticScale: 1,
      isTransitioning: false,
    })
    this.boundaryRawOverPull = 0
    return confirm
  }

  /**
   * 给调用点的动画计划（`:163-205`）。
   * 注意：状态机已经把档位落定了，这里只描述「让画面从当前进度走到终点」该怎么动。
   * `transitionProgress` 由调用点在自己的动画帧里写回（`setTransitionProgress`），
   * 这样 UI 线程动画与状态机不必互相等待。
   */
  pinchAnimationPlan(committed: boolean, velocityDp = 0, progressVelocity = velocityDp / 1000): PinchAnimationPlan {
    const from = this.snapshot.transitionProgress
    const to = committed ? 1 : 0
    const baseDuration = committed ? LAYOUT_COMMIT_DURATION_MS : LAYOUT_ROLLBACK_DURATION_MS

    const orientedVelocity = this.isZoomInTransition ? -progressVelocity : progressVelocity
    const forwarded =
      (committed && from > 0.8) || (!committed && from < 0.2) ? orientedVelocity / 4 : 0

    let validVelocity = 0
    if (committed && forwarded > 0) validVelocity = Math.min(Math.max(forwarded, 2), 8)
    else if (!committed && forwarded < 0) validVelocity = Math.min(Math.max(forwarded, -8), -3.5)

    const velocityDuration =
      validVelocity !== 0
        ? Math.max(1, Math.ceil((Math.abs(to - from) / Math.abs(validVelocity)) * 1000))
        : null

    const durationMs =
      velocityDuration ??
      Math.min(
        Math.max(Math.round(Math.abs(to - from) * baseDuration), committed ? 100 : baseDuration / 3),
        baseDuration
      )

    const easedByVelocity = velocityDuration != null
    const elasticActive = Math.abs(this.snapshot.transitionScaleFactor - 1) >= 0.001
    const finalDuration = elasticActive ? Math.max(durationMs, ELASTIC_REBOUND_DURATION_MS) : durationMs

    return {
      from,
      to,
      durationMs: finalDuration,
      easing: easedByVelocity ? 'linear' : 'cosine',
    }
  }

  /** 动画帧里调用：把当前进度写回（调用点负责驱动动画） */
  setTransitionProgress(progress: number): void {
    this.patch({ transitionProgress: clamp01(progress) })
  }

  /** 打断（切页、多选态进入、组件卸载）：回滚到源档位，`:126-139` */
  cancelPinch(): void {
    const s = this.snapshot
    if (!s.isTransitioning && !s.isPinching) return
    if (s.isTransitioning) {
      this.patch({
        currentLayout: s.sourceLayout,
        targetLayout: s.sourceLayout,
        transitionProgress: 1,
        transitionScaleFactor: 1,
        boundaryElasticScale: 1,
        isTransitioning: false,
        isPinching: false,
      })
    } else {
      this.patch({ boundaryElasticScale: 1, isPinching: false })
    }
    this.boundaryRawOverPull = 0
  }

  /** 非手势来源的改档（点按钮 / 读持久化偏好），`:141-151` */
  onExternalLayout(layout: number): void {
    const s = this.snapshot
    if (layout === s.currentLayout || s.isTransitioning || s.isPinching) return
    this.patch({
      currentLayout: layout,
      sourceLayout: layout,
      targetLayout: layout,
      transitionProgress: 1,
      transitionScaleFactor: 1,
      boundaryElasticScale: 1,
    })
    this.boundaryRawOverPull = 0
  }

  private nextLayout(towardGrid: boolean): number | null {
    const order = libraryLayoutOrder(this.snapshot.currentLayout)
    const targetOrder = towardGrid ? order - 1 : order + 1
    if (targetOrder < 0 || targetOrder > 3) return null
    return libraryLayoutForOrder(targetOrder)
  }

  private beginTransition(target: number): void {
    this.patch({
      sourceLayout: this.snapshot.currentLayout,
      targetLayout: target,
      transitionProgress: 0,
      transitionScaleFactor: 1,
      boundaryElasticScale: 1,
      isTransitioning: true,
    })
    this.boundaryRawOverPull = 0
  }

  private updateBoundaryElastic(rawDelta: number): void {
    this.boundaryAnimationGeneration += 1
    const settled = this.snapshot.currentLayout
    this.boundaryRawOverPull = rawDelta > 0 ? Math.abs(rawDelta) : -Math.abs(rawDelta)
    this.patch({
      sourceLayout: settled,
      targetLayout: settled,
      transitionProgress: 1,
      transitionScaleFactor: 1,
      boundaryElasticScale: computeBoundaryElasticScale(this.boundaryRawOverPull),
      isTransitioning: false,
    })
  }

  /**
   * 越界松手回弹（`:230-254`）。这里只落终值 1；**起点**存进 `boundaryReboundFrom`，
   * 调用点用 `getBoundaryReboundStart()` 取，再用 `ELASTIC_REBOUND_DURATION_MS`(350ms)
   * + `cubicEaseOut` 把它补间回 1。
   */
  private animateBoundaryBack(): void {
    this.boundaryAnimationGeneration += 1
    this.boundaryReboundFrom =
      Math.abs(this.boundaryRawOverPull) < 0.001 ? 1 : this.snapshot.boundaryElasticScale
    this.patch({ boundaryElasticScale: 1 })
    this.boundaryRawOverPull = 0
  }

  /** 越界回弹的起点（1 表示本来就没过拉） */
  getBoundaryReboundStart(): number {
    return this.boundaryReboundFrom
  }

  private patch(next: Partial<LibraryPinchSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next }
    this.onChange?.(this.snapshot)
  }
}

/** 过渡中手指反向过拉时的临时缩放，`:294-303` */
function elasticScale(signedDelta: number, isZoomIn: boolean): number {
  const overPull = signedDelta > 1 ? signedDelta - 1 : signedDelta < 0 ? signedDelta : null
  if (overPull === null) return 1
  const direction = isZoomIn ? 1 : -1
  const offset = computeElasticOverpullOffset(overPull)
  return Math.min(Math.max(1 + offset * direction, 0.9105), 1.0895)
}

/** 越界时的缩放，`:305-308` */
export function computeBoundaryElasticScale(rawOverPull: number): number {
  return Math.min(Math.max(1 + computeElasticOverpullOffset(rawOverPull), 0.9105), 1.0895)
}

/** 阻尼曲线，`:310-324`（`sqrt(v * 0.2) * 0.2`，最大约 ±0.0895） */
function computeElasticOverpullOffset(rawOverPull: number): number {
  if (rawOverPull > 0) {
    const v = Math.min(Math.max(rawOverPull, 0) / 3, 1)
    return Math.sqrt(v * 0.2) * 0.2
  }
  if (rawOverPull < 0) {
    const reverse = (1 - Math.min(Math.max(1 + rawOverPull, 0.1), 1)) / 0.9
    return -(Math.sqrt(Math.min(Math.max(reverse, 0), 1) * 0.2) * 0.2)
  }
  return 0
}

/** 余弦缓动（无速度时的补间），`:196-197` */
export function cosineEase(fraction: number): number {
  return (1 - Math.cos(Math.PI * clamp01(fraction))) / 2
}

/** 三次缓出（越界回弹用），`:326-329` */
export function cubicEaseOut(fraction: number): number {
  const remaining = 1 - clamp01(fraction)
  return 1 - remaining * remaining * remaining
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1)
}

/** 供页面层做「档位 → 初始状态机」用，避免各处手写 `new LibraryPinchState(LIBRARY_LAYOUT.LIST)` */
export function createLibraryPinchState(
  initialLayout: number = LIBRARY_LAYOUT.LIST,
  onChange?: (snapshot: LibraryPinchSnapshot) => void
): LibraryPinchState {
  return new LibraryPinchState(initialLayout, onChange)
}
