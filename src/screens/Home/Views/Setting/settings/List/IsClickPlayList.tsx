import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem settingKey="list.isClickPlayList" label="setting_list_click_action" />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
