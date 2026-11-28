import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="theme.dynamicBgGlobal"
      label="setting_basic_theme_dynamic_bg_global"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
