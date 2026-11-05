import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { setDesktopLyricSingleLine } from '@/core/desktopLyric'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="desktopLyric.isSingleLine"
      label="setting_lyric_desktop_single_line"
      onChange={(next) => {
        void setDesktopLyricSingleLine(next).then(() => {
          updateSetting({ 'desktopLyric.isSingleLine': next })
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
