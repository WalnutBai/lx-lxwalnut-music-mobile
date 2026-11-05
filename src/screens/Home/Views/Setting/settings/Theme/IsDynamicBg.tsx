import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem settingKey="theme.dynamicBg" label="setting_basic_theme_dynamic_bg" />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
    // marginBottom: 15,
  },
})
