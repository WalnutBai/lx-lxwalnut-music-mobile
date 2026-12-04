import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle } from '@/utils/tools'
import { scaleSizeW } from '@/utils/pixelRatio'
import { usePlayerForeground } from '@/screens/PlayDetail/usePlayerInk'
import React, { forwardRef } from 'react'

export const BTN_WIDTH = scaleSizeW(36)
const BTN_ICON_SIZE = 24

const Btn = forwardRef(
  (
    {
      icon,
      color,
      onPress,
      onLongPress,
      accessibilityLabel,
    }: {
      icon: string
      color?: string
      onPress: () => void
      onLongPress?: () => void
      accessibilityLabel?: string
    },
    ref: React.Ref<TouchableOpacity>
  ) => {
    const foreground = usePlayerForeground()
    return (
      <TouchableOpacity
        ref={ref}
        style={{ ...styles.cotrolBtn, width: BTN_WIDTH, height: BTN_WIDTH }}
        activeOpacity={0.5}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityLabel={accessibilityLabel}
      >
        {icon.startsWith('svg:') ? (
          <SvgIcon
            name={icon.replace('svg:', '')}
            color={color ?? foreground}
            size={BTN_ICON_SIZE}
          />
        ) : (
          <Icon name={icon} color={color ?? foreground} size={BTN_ICON_SIZE} />
        )}
      </TouchableOpacity>
    )
  }
)

export default Btn

const styles = createStyle({
  cotrolBtn: {
    marginLeft: 5,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
