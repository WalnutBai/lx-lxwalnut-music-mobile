import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isOldPlayerStyle"
      label="setting_basic_restore_old_player_style"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
