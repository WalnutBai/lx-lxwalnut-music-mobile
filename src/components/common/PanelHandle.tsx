import { memo, useRef } from 'react'
import { PanResponder, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

const W = 38
const H = 4
const CLOSE_DY = 48

interface Props {
  marginTop?: number
  marginBottom?: number
  onDragClose?: () => void
}

export default memo(({ marginTop = 10, marginBottom = 8, onDragClose }: Props) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const closeRef = useRef(onDragClose)
  closeRef.current = onDragClose

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dy >= CLOSE_DY) closeRef.current?.()
      },
    })
  ).current

  return (
    <View
      style={{
        height: s(16),
        marginTop: s(marginTop),
        marginBottom: s(marginBottom),
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no"
      {...(onDragClose ? responder.panHandlers : { pointerEvents: 'none' as const })}
    >
      <View
        style={{
          width: s(W),
          height: s(H),
          borderRadius: s(2),
          backgroundColor: theme['c-font-label'],
          opacity: 0.35,
        }}
      />
    </View>
  )
})
