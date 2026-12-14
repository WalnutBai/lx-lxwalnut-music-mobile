import type { ViewStyle } from 'react-native'

export const drawerShadow = (isDark: boolean): ViewStyle => ({
  shadowColor: '#000',
  shadowOffset: { width: 0, height: -10 },
  shadowOpacity: isDark ? 0.62 : 0.24,
  shadowRadius: 28,
  elevation: 30,
})
