import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="playDetail.isKeepAwake"
      label="setting_basic_play_detail_keep_awake"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
