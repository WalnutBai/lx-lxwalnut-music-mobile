import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="theme.isLandscapeStretch"
      label="setting_basic_theme_landscape_stretch"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
