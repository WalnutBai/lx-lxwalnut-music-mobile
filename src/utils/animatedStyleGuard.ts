import { createElement, forwardRef } from 'react'
import { Animated, StyleSheet } from 'react-native'

const TRANSFORM_KEYS = [
  'scale',
  'scaleX',
  'scaleY',
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
] as const

const hasTransformKey = (style: unknown): boolean => {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return false
  const record = style as Record<string, unknown>
  for (const key of TRANSFORM_KEYS) {
    if (record[key] !== undefined) return true
  }
  return false
}

const moveToTransform = (source: Record<string, unknown>): string[] => {
  const transform = Array.isArray(source.transform) ? [...source.transform] : []
  const moved: string[] = []
  for (const key of TRANSFORM_KEYS) {
    const value = source[key]
    if (value === undefined) continue
    transform.push({ [key]: value })
    delete source[key]
    moved.push(key)
  }
  if (moved.length) source.transform = transform
  return moved
}

const report = (moved: string[]) => {
  const stack = new Error().stack?.split('\n').slice(1, 6).join(' | ') ?? ''
  console.warn(`[ANIM_STYLE] 顶层 ${moved.join(',')} 已并入 transform。调用栈: ${stack}`)
}

const normalize = (style: unknown) => {
  if (!style) return style

  if (Array.isArray(style)) {
    let changed = false
    const next = style.map((item) => {
      if (!hasTransformKey(item)) return item
      const flat = StyleSheet.flatten(item) as Record<string, unknown> | undefined
      if (!flat) return item
      const moved = moveToTransform(flat)
      if (!moved.length) return item
      changed = true
      report(moved)
      return flat
    })
    return changed ? next : style
  }

  if (!hasTransformKey(style)) return style
  const clone = { ...(style as Record<string, unknown>) }
  const moved = moveToTransform(clone)
  if (!moved.length) return style
  report(moved)
  return clone
}

// Lists are intentionally excluded: wrapping them would change their ref surface.
const COMPONENT_NAMES = ['View', 'Text', 'Image', 'ScrollView'] as const

const createGuarded = (original: unknown, name: string) => {
  const Guarded = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    return createElement(original as never, { ...props, style: normalize(props.style), ref })
  })
  Guarded.displayName = `Animated.${name}`
  return Guarded
}

const target = Animated as unknown as Record<string, unknown>
if (!target.__transformGuardApplied) {
  Object.defineProperty(target, '__transformGuardApplied', { value: true, enumerable: false })
  for (const name of COMPONENT_NAMES) {
    const original = target[name]
    if (original == null) continue
    target[name] = createGuarded(original, name)
  }
}

export default normalize
