import { memo } from 'react'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export default memo(({ title }: { title: string }) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  return (
    <Text
      style={{
        borderLeftWidth: s(5),
        borderLeftColor: theme['c-primary'],
        paddingLeft: s(12),
        marginTop: s(12),
        marginBottom: s(10),
        fontWeight: '600',
      }}
      size={15}
    >
      {title}
    </Text>
  )
})
