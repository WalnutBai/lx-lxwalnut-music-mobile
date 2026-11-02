import { memo, useMemo } from 'react'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from './Text'

const styles = createStyle({
  text: {
    // paddingLeft: 4,
    // paddingRight: 4,
    // borderRadius: 2,
    // lineHeight: 12,
    // marginTop: 2,
    marginRight: 5,
    fontWeight: '400',
    // marginRight: 5,
    // marginBottom: 2,
    // alignSelf: 'flex-start',
    alignSelf: 'center',
  },
})

export type BadgeType =
  | 'normal'
  | 'secondary'
  | 'tertiary'
  | 'sq'
  | 'hq'
  | 'vip'
  | 'master'
  | 'atmos_plus'
  | 'atmos'
  | 'hires'
  | 'grey'

export default memo(
  ({
    type = 'normal',
    children,
    size = 9,
    bold = false,
  }: {
    type?: BadgeType
    children: string
    size?: number
    bold?: boolean
  }) => {
    const theme = useTheme()
    // console.log(visible)
    const colors = useMemo(() => {
      const colors = { textColor: '' }
      switch (type) {
        case 'normal':
          // colors.bgColor = theme.primary
          colors.textColor = theme['c-badge-primary']
          break
        case 'vip':
          colors.textColor = 'rgb(214, 69, 65)' // A strong red color
          break
        case 'sq':
          colors.textColor = '#ffc107' // Bright yellow
          break
        case 'hq':
          colors.textColor = '#007aff' // Blue
          break
        case 'secondary':
          colors.textColor = '#b22222' // Brownish red / Dark red (24bit)
          break
        case 'tertiary':
          // colors.bgColor = theme.primary
          colors.textColor = theme['c-badge-secondary']
          break
        case 'master':
          colors.textColor = '#d32f2f' // Red for Master
          break
        case 'atmos_plus':
          colors.textColor = '#9c27b0' // Purple for Atmos+
          break
        case 'atmos':
          colors.textColor = '#ff9800' // Orange for Atmos
          break
        case 'hires':
          colors.textColor = '#e91e63' // Pink for Hi-Res
          break
        case 'grey':
          colors.textColor = '#888888' // Grey
          break
      }
      return colors
    }, [type, theme])

    return (
      <Text
        style={[styles.text, bold && { fontWeight: 'bold' }]}
        size={size}
        color={colors.textColor}
      >
        {children}
      </Text>
    )
  }
)
