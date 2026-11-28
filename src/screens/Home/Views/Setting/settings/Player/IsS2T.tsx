import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem settingKey="player.isS2t" label="setting_play_s2t" />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
    marginBottom: 10,
  },
})
