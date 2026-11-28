import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isEnableWordByWordLyric"
      label="setting_basic_word_by_word_lyric"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
