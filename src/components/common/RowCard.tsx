import { memo, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSurface } from '@/store/theme/hook'


export const ROW_CARD = {
  radius: 7,
  gap: 7,
  insetX: 6.6,
} as const

export interface RowCardProps {
  children?: ReactNode
  
  style?: StyleProp<ViewStyle>
}

const RowCardInner = ({ children, style }: RowCardProps) => {
  const surface = useSurface()

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: surface.surface, borderColor: surface.border },
        style,
      ]}
    >
      {children}
    </View>
  )
}

RowCardInner.displayName = 'RowCard'

export default memo(RowCardInner)

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: ROW_CARD.radius,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
})
