import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { setShowDesktopLyricToggleAnima } from '@/core/desktopLyric'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="desktopLyric.showToggleAnima"
      label="setting_lyric_desktop_toggle_anima"
      onChange={(next) => {
        void setShowDesktopLyricToggleAnima(next).then(() => {
          updateSetting({ 'desktopLyric.showToggleAnima': next })
        })
      }}
    />
  </View>
))

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
