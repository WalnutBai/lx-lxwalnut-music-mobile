import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="search.isShowHistorySearch"
      label="setting_search_show_history_search"
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
