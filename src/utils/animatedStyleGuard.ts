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

const hasTransformKey = (node: unknown, depth = 0): boolean => {
  if (!node || typeof node !== 'object' || depth > 3) return false
  if (Array.isArray(node)) return node.some((item) => hasTransformKey(item, depth + 1))
  const record = node as Record<string, unknown>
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

const report = (moved: string[], original: unknown) => {
  const stack = new Error().stack?.split('\n').slice(1, 7).join(' | ') ?? ''
  let shape = ''
  try {
    shape = JSON.stringify(original)?.slice(0, 300) ?? ''
  } catch {
    shape = '(unserializable)'
  }
  console.warn(
    `[ANIM_STYLE] 顶层 ${moved.join(',')} 已并入 transform。style=${shape} 调用栈: ${stack}`
  )
}

const normalize = (style: unknown) => {
  if (!style) return style
  if (!hasTransformKey(style)) return style

  const flat = StyleSheet.flatten(style as never) as Record<string, unknown> | undefined
  if (!flat) return style

  const source = { ...flat }
  const moved = moveToTransform(source)
  if (!moved.length) return style
  report(moved, style)
  return source
}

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

  for (const name of ['View', 'Text', 'Image', 'ScrollView'] as const) {
    const original = target[name]
    if (original == null) continue
    target[name] = createGuarded(original, name)
  }

  // Custom animated components (e.g. Animated.createAnimatedComponent) never go
  // through Animated.View, so wrap the factory as well.
  const originalFactory = target.createAnimatedComponent as
    | ((component: unknown) => unknown)
    | undefined
  if (typeof originalFactory === 'function') {
    target.createAnimatedComponent = (component: unknown) => {
      const original = originalFactory(component)
      const Guarded = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
        return createElement(original as never, {
          ...props,
          style: normalize(props.style),
          ref,
        })
      })
      Guarded.displayName = 'AnimatedComponent(guarded)'
      return Guarded
    }
  }
}

export default normalize
