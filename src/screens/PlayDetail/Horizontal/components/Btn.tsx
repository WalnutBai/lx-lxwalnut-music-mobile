import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'

import usePageScale from '../usePageScale'

// 设计值：热区 42（与页头同高）/ 图标 20，渲染尺寸由 usePageScale 等比计算
export const BTN_WIDTH_RAW = 42
export const BTN_ICON_SIZE_RAW = 20

export default ({
  icon,
  size,
  color,
  onPress,
  onLongPress,
}: {
  icon: string
  size?: number
  color?: string
  onPress: () => void
  onLongPress?: () => void
}) => {
  const theme = useTheme()
  const { s } = usePageScale()
  const btnWidth = s(BTN_WIDTH_RAW)
  return (
    <TouchableOpacity
      style={{ ...styles.cotrolBtn, width: btnWidth, height: btnWidth }}
      activeOpacity={0.5}
      onPress={onPress}
      onLongPress={onLongPress}
    >
      <Icon name={icon} color={color ?? theme['c-550']} rawSize={s(size ?? BTN_ICON_SIZE_RAW)} />
    </TouchableOpacity>
  )
}

const styles = createStyle({
  cotrolBtn: {
    // marginLeft: 5,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
