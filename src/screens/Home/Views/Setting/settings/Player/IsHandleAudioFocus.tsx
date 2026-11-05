import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isHandleAudioFocus"
      label="setting_play_audio_mix"
      invert
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
