import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isAutoCleanPlayedList"
      label="setting_play_auto_clean_played_list"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
