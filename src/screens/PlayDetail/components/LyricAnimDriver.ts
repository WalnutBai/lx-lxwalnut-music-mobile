import { type RefObject } from 'react'
import { type View } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'

/**
 * 逐字歌词裁剪动画的全局单例驱动器。
 *
 * 所有 LineWord 注册到此 driver，由一个 RAF 循环统一驱动。
 * 优势：
 *   - N 个视觉行 = 1 个 RAF 循环（改前 N 个）
 *   - 每帧只读一次 playerState（改前 N 次）
 *   - setNativeProps 批量更新（改前 N 次 bridge 调用）
 */

const clock = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
  return Date.now()
}

interface AnimEntry {
  ref: RefObject<View | null>
  lineTime: number
  total: number
  textWidth: number
  textLeft: number
  lastWidth: number
}

// （Skia 真逐字行已改为 UI 线程直读 lyricClock 时钟，不再经本驱动器；
//  本驱动器只服务旧 LineWord 假扫兜底路径。见 SkiaWordLine.tsx 顶部注释。）

class LyricAnimDriverImpl {
  private entries = new Map<string, AnimEntry>()
  private rafId = 0
  private running = false
  private syncStoreMs = -1
  private syncClockAt = 0

  register(id: string, ref: RefObject<View | null>, lineTime: number, total: number) {
    this.entries.set(id, { ref, lineTime, total, textWidth: 0, textLeft: 0, lastWidth: -1 })
    this.ensureRunning()
  }

  unregister(id: string) {
    this.entries.delete(id)
    if (this.entries.size === 0) this.stop()
  }

  updateParams(id: string, lineTime: number, total: number) {
    const e = this.entries.get(id)
    if (e) { e.lineTime = lineTime; e.total = total }
  }

  updateLayout(id: string, textWidth: number, textLeft: number) {
    const e = this.entries.get(id)
    if (e) { e.textWidth = textWidth; e.textLeft = textLeft }
  }

  private ensureRunning() {
    if (this.running) return
    this.running = true
    this.rafId = requestAnimationFrame(this.tick)
  }

  private stop() {
    this.running = false
    cancelAnimationFrame(this.rafId)
  }

  private tick = () => {
    if (this.entries.size === 0) { this.running = false; return }

    const storeMs = playerState.progress.nowPlayTime * 1000
    const isPlay = playerState.isPlay
    const rate = settingState.setting['player.playbackRate'] || 1

    if (this.syncStoreMs !== storeMs || !isPlay) {
      this.syncStoreMs = storeMs
      this.syncClockAt = clock()
    }

    const currentMs = isPlay
      ? storeMs + (clock() - this.syncClockAt) * rate
      : storeMs

    this.entries.forEach((e) => {
      const { ref, lineTime, total, textWidth, textLeft } = e
      if (lineTime < 0 || textWidth <= 0 || !ref.current) return

      const speedFactor = 0.82  // < 1.0 = 动画提前完成，> 1.0 = 动画滞后完成
      let p = total > 0 ? (currentMs - lineTime) / (total * speedFactor) : 1
      p = Math.max(0, Math.min(1, p))

      const w = p * textWidth
      if (Math.abs(w - e.lastWidth) < 0.5) return
      e.lastWidth = w
      ref.current.setNativeProps({ style: { left: textLeft, width: w } })
    })

    this.rafId = requestAnimationFrame(this.tick)
  }
}

export const lyricAnimDriver = new LyricAnimDriverImpl()
