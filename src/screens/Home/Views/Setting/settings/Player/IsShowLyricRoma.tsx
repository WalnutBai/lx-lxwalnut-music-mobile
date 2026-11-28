import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { toggleRoma } from '@/core/lyric'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isShowLyricRoma"
      label="setting_play_show_roma"
      onChange={(next) => {
        updateSetting({ 'player.isShowLyricRoma': next })
        void toggleRoma(next)
      }}
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
