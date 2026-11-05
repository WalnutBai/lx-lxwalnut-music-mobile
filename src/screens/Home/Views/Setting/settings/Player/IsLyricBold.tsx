import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem settingKey="player.isLyricBold" label="setting_play_lyric_bold" />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
