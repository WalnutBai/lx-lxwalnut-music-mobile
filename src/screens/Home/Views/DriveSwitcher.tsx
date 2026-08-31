import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { setNavActiveId } from '@/core/common'
import { useTheme } from '@/store/theme/hook'

type Drive = 'onedrive' | 'webdav'

export default memo(({ active }: { active: Drive }) => {
  const theme = useTheme()
  const targetNavId = active === 'onedrive' ? 'nav_webdav' : 'nav_onedrive'
  const targetLabel = active === 'onedrive' ? 'WebDAV' : 'OneDrive'

  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => setNavActiveId(targetNavId)}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={`切换到${targetLabel}`}
    >
      <Text size={13} color={theme['c-primary-font']} numberOfLines={1}>
        切换
      </Text>
      <SvgIcon name="platform-switch" size={18} color={theme['c-primary']} />
    </TouchableOpacity>
  )
})

const styles = StyleSheet.create({
  button: {
    minWidth: 96,
    minHeight: 44,
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
    paddingLeft: 12,
  },
})
