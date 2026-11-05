import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.enableAutoToggleSource"
      label="setting_play_enable_auto_toggle_source"
      helpDesc="setting_play_enable_auto_toggle_source_tip"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
