import { StyleSheet } from 'react-native'

import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

export const MENU_TOKENS = {
  hair: StyleSheet.hairlineWidth,
  gripH: 18,
  headH: 44,
  sectionH: 28,
  cellH: 52,
  radiusTop: 14,
} as const

export const useMenuMetrics = () => {
  const { ak, s } = useAk()
  return { ak, s, tokens: MENU_TOKENS }
}
