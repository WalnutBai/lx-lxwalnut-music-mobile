import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { toggleDesktopLyricLock } from '@/core/desktopLyric'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="desktopLyric.isLock"
      label="setting_lyric_desktop_lock"
      onChange={(next) => {
        void toggleDesktopLyricLock(next).then(() => {
          updateSetting({ 'desktopLyric.isLock': next })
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
