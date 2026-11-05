import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { toggleTranslation } from '@/core/lyric'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="player.isShowLyricTranslation"
      label="setting_play_show_translation"
      onChange={(next) => {
        updateSetting({ 'player.isShowLyricTranslation': next })
        void toggleTranslation(next)
      }}
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
