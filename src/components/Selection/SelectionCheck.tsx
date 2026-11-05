import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'

export default memo(
  ({
    selected,
    size = 22,
    rawSize,
  }: {
    selected: boolean
    size?: number
    rawSize?: number
  }) => {
    const theme = useTheme()
    const boxSize = rawSize ?? scaleSizeW(size)
    return (
      <View
        style={[
          styles.box,
          {
            width: boxSize,
            height: boxSize,
            borderRadius: boxSize / 2,
            backgroundColor: selected ? theme['c-primary'] : 'rgba(0,0,0,0)',
            borderColor: selected ? theme['c-primary'] : theme['c-surface-border'],
          },
        ]}
      >
        {selected ? (
          <SvgIcon name="check" size={boxSize * 0.62} color={theme['c-on-primary'] as string} />
        ) : null}
      </View>
    )
  }
)

const styles = createStyle({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
})
