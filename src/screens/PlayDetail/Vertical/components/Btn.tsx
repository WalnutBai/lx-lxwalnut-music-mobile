import { TouchableOpacity } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'

export const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)
export const IMMERSIVE_ENTRY_WIDTH = 44

export const ImmersiveEntryButton = ({ color, onPress }: { color?: string; onPress: () => void }) => {
  const theme = useTheme()
  const size = scaleSizeW(24)
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="进入沉浸模式"
      style={[styles.button, { width: IMMERSIVE_ENTRY_WIDTH }]}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"
          fill={color ?? theme['c-font']}
        />
      </Svg>
    </TouchableOpacity>
  )
}

export default ({
  icon,
  color,
  onPress,
}: {
  icon: string
  color?: string
  onPress: () => void
}) => {
  return (
    <TouchableOpacity onPress={onPress} style={{ ...styles.button, width: HEADER_HEIGHT }}>
      <Icon name={icon} color={color} size={18} />
    </TouchableOpacity>
  )
}

const styles = createStyle({
  button: {
    justifyContent: 'center',
    alignItems: 'center',
    height: '100%',
    flex: 0,
  },
})
