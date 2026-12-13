import { StyleSheet } from 'react-native'

import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

export const MENU_TOKENS = {
  hair: StyleSheet.hairlineWidth,
  gripH: 18,
  headH: 64,
  headCover: 52,
  sectionH: 24,
  cellH: 52,
  iconBox: 26,
  cellPadX: 12,
  groupGap: 2,
  radiusTop: 14,
  bodyPadBottom: 8,
} as const

export const useMenuMetrics = () => {
  const { ak, s } = useAk()
  return { ak, s, tokens: MENU_TOKENS }
}
