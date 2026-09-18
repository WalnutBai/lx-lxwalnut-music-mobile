/**
 * 播放详情背景「界面调试」的**内存预览覆盖层**。
 *
 * 为什么需要这一层中间态，而不是拖拽时直接写设置：
 * `updateSetting()` → `store/setting/action.ts` 的 `updateSetting()` →
 * `void saveData(storageDataPrefix.setting, state.setting)`，
 * 也就是**每一次调用都会把整份设置对象异步写进 AsyncStorage，没有防抖**。
 * 拖拽分隔线是逐帧回调（60fps），直接写设置等于每秒 60 次整份设置落盘 ——
 * 既卡顿又伤闪存。
 *
 * 所以拖拽期间只写这个模块级的内存值（`setBgTunePreview`），
 * 由 `GradientBackground` 订阅它做实时预览；松手时才一次性 `updateSetting()` 落盘。
 * 落盘后预览被清空，画面从「预览值」切到「设置值」——两者数值相同，所以不跳。
 *
 * ⚠️ 这里**刻意不用 `useSyncExternalStore`**：本仓库的 React 版本不一定带它，
 * 手写 `useState` + 订阅足够，且不引入版本依赖。
 */

import { useEffect, useState } from 'react'
import type { BgTuneParams } from './bgTune'

let preview: BgTuneParams | null = null
const listeners = new Set<() => void>()

/** 当前预览值；没有预览时为 null（调用方回落到设置里的值） */
export const getBgTunePreview = () => preview

/**
 * 设置 / 清空预览值。
 * 传 null 表示清空（松手落盘后、或调试界面卸载时都要清）。
 */
export const setBgTunePreview = (next: BgTuneParams | null) => {
  if (preview === next) return
  preview = next
  // 拷贝一份再遍历：监听器在回调里退订是合法操作，直接遍历 Set 会踩到迭代器失效
  Array.from(listeners).forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 订阅预览值。没有预览时返回 null。 */
export const useBgTunePreview = (): BgTuneParams | null => {
  const [value, setValue] = useState(preview)

  useEffect(() => {
    // 订阅之前 preview 可能已经被改过（例如首帧之前就开始了拖拽），补读一次
    setValue(preview)
    return subscribe(() => {
      setValue(preview)
    })
  }, [])

  return value
}
