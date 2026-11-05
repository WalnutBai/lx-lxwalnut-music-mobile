import { useEffect, useRef, useState } from 'react'
import type { View } from 'react-native'
import useKeyboard from './useKeyboard'

const RESIZE_TOLERANCE = 40
const MEASURE_DELAY = 80
const BASELINE_DELAY = 300

export default () => {
  const containerRef = useRef<View>(null)
  const contentRef = useRef<View>(null)
  const baseHeightRef = useRef(0)
  const { keyboardShown, keyboardHeight } = useKeyboard()
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    if (keyboardShown) return
    setOffset(0)
    const timer = setTimeout(() => {
      containerRef.current?.measureInWindow((_x, _y, _w, h) => {
        baseHeightRef.current = h
      })
    }, BASELINE_DELAY)
    return () => clearTimeout(timer)
  }, [keyboardShown])

  useEffect(() => {
    if (!keyboardShown || keyboardHeight <= 0) return
    const timer = setTimeout(() => {
      containerRef.current?.measureInWindow((_x, oy, _w, oh) => {
        contentRef.current?.measureInWindow((_cx, cy, _cw, ch) => {
          const windowResized = baseHeightRef.current > 0 && oh < baseHeightRef.current - RESIZE_TOLERANCE
          if (windowResized) {
            setOffset(0)
            return
          }
          const need = Math.round(cy + ch - (oy + oh - keyboardHeight))
          setOffset(need > 0 ? need : 0)
        })
      })
    }, MEASURE_DELAY)
    return () => clearTimeout(timer)
  }, [keyboardShown, keyboardHeight])

  return { offset, containerRef, contentRef }
}
