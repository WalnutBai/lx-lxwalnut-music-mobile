
import { LIBRARY_LAYOUT, libraryLayoutForOrder, libraryLayoutOrder } from './libraryLayout'

export const LAYOUT_COMMIT_DURATION_MS = 500
export const LAYOUT_ROLLBACK_DURATION_MS = 500
export const ELASTIC_REBOUND_DURATION_MS = 350
export const VELOCITY_THRESHOLD_DP = 500
export const POSITION_THRESHOLD = 0.3

export interface LibraryPinchSnapshot {
  currentLayout: number
  sourceLayout: number
  targetLayout: number
  transitionProgress: number
  transitionScaleFactor: number
  boundaryElasticScale: number
  isTransitioning: boolean
  isPinching: boolean
}

export interface PinchAnimationPlan {
  from: number
  to: number
  durationMs: number
  easing: 'linear' | 'cosine'
}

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

  getFocal(): { x: number; y: number } {
    return { x: this.focalX, y: this.focalY }
  }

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

  updatePinch(rawDelta: number, velocityDp: number): void {
    const frameDelta = rawDelta - this.previousRawDelta
    this.previousRawDelta = rawDelta
    if (Math.abs(frameDelta) < 0.000001) return

    const towardGrid = frameDelta > 0
    if (!this.snapshot.isTransitioning) {
      const target = this.nextLayout(towardGrid)
      if (target == null) {
        this.updateBoundaryElastic(rawDelta)
        return
      }
      this.beginTransition(target)
      this.logicalProgress = 0
    }

    this.logicalProgress += this.isZoomInTransition ? -frameDelta : frameDelta
    const progress = clamp01(this.logicalProgress)
    this.patch({
      transitionProgress: progress,
      transitionScaleFactor: elasticScale(this.logicalProgress, this.isZoomInTransition),
    })
  }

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

  setTransitionProgress(progress: number): void {
    this.patch({ transitionProgress: clamp01(progress) })
  }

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

  private animateBoundaryBack(): void {
    this.boundaryAnimationGeneration += 1
    this.boundaryReboundFrom =
      Math.abs(this.boundaryRawOverPull) < 0.001 ? 1 : this.snapshot.boundaryElasticScale
    this.patch({ boundaryElasticScale: 1 })
    this.boundaryRawOverPull = 0
  }

  getBoundaryReboundStart(): number {
    return this.boundaryReboundFrom
  }

  private patch(next: Partial<LibraryPinchSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next }
    this.onChange?.(this.snapshot)
  }
}

function elasticScale(signedDelta: number, isZoomIn: boolean): number {
  const overPull = signedDelta > 1 ? signedDelta - 1 : signedDelta < 0 ? signedDelta : null
  if (overPull === null) return 1
  const direction = isZoomIn ? 1 : -1
  const offset = computeElasticOverpullOffset(overPull)
  return Math.min(Math.max(1 + offset * direction, 0.9105), 1.0895)
}

export function computeBoundaryElasticScale(rawOverPull: number): number {
  return Math.min(Math.max(1 + computeElasticOverpullOffset(rawOverPull), 0.9105), 1.0895)
}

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

export function cosineEase(fraction: number): number {
  return (1 - Math.cos(Math.PI * clamp01(fraction))) / 2
}

export function cubicEaseOut(fraction: number): number {
  const remaining = 1 - clamp01(fraction)
  return 1 - remaining * remaining * remaining
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1)
}

export function createLibraryPinchState(
  initialLayout: number = LIBRARY_LAYOUT.LIST,
  onChange?: (snapshot: LibraryPinchSnapshot) => void
): LibraryPinchState {
  return new LibraryPinchState(initialLayout, onChange)
}
