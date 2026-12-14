import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import { useSheetPalette } from '@/components/common/menu/sheetKit'

export default memo(({ children }: { children: ReactNode }) => {
  const { s, palette } = useSheetPalette()

  return (
    <View
      style={{
        marginHorizontal: s(14),
        marginBottom: s(10),
        borderRadius: s(16),
        backgroundColor: palette.card,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  )
})
