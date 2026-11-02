import { type RefObject } from 'react'
import { type View } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'

const clock = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function')
    return performance.now()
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

export const LYRIC_WORD_AHEAD_MS = 300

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
    if (e) {
      e.lineTime = lineTime
      e.total = total
    }
  }

  updateLayout(id: string, textWidth: number, textLeft: number) {
    const e = this.entries.get(id)
    if (e) {
      e.textWidth = textWidth
      e.textLeft = textLeft
    }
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
    if (this.entries.size === 0) {
      this.running = false
      return
    }

    const storeMs = playerState.progress.nowPlayTime * 1000
    const isPlay = playerState.isPlay
    const rate = settingState.setting['player.playbackRate'] || 1

    if (this.syncStoreMs !== storeMs || !isPlay) {
      this.syncStoreMs = storeMs
      this.syncClockAt = clock()
    }

    const currentMs = isPlay ? storeMs + (clock() - this.syncClockAt) * rate : storeMs

    this.entries.forEach((e) => {
      const { ref, lineTime, total, textWidth, textLeft } = e
      if (lineTime < 0 || textWidth <= 0 || !ref.current) return

      const speedFactor = 0.82
      let p = total > 0 ? (currentMs - LYRIC_WORD_AHEAD_MS - lineTime) / (total * speedFactor) : 1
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
