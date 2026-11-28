import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'

import usePageScale from '../usePageScale'

export const BTN_WIDTH_RAW = 32
export const BTN_ICON_SIZE_RAW = 22

export default ({
  icon,
  color,
  onPress,
}: {
  icon: string
  color?: string
  onPress: () => void
}) => {
  const theme = useTheme()
  const { s } = usePageScale()
  const btnWidth = s(BTN_WIDTH_RAW)
  return (
    <TouchableOpacity
      style={{ ...styles.cotrolBtn, width: btnWidth, height: btnWidth }}
      activeOpacity={0.5}
      onPress={onPress}
    >
      {icon.startsWith('svg:') ? (
        <SvgIcon
          name={icon.replace('svg:', '')}
          color={color ?? theme['c-font-label']}
          rawSize={s(BTN_ICON_SIZE_RAW)}
        />
      ) : (
        <Icon name={icon} color={color ?? theme['c-font-label']} rawSize={s(BTN_ICON_SIZE_RAW)} />
      )}
    </TouchableOpacity>
  )
}

const styles = createStyle({
  cotrolBtn: {
    marginBottom: 5,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
