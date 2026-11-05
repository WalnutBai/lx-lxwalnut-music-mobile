import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { applyTheme } from '@/core/theme'
import themeState from '@/store/theme/state'
import { getTheme } from '@/theme/themes'
import { createStyle } from '@/utils/tools'

export default memo(() => (
  <View style={styles.content}>
    <ToggleSettingItem
      settingKey="common.isDarkTheme"
      label="setting_basic_theme_dark_theme"
      onChange={(value) => {
        updateSetting(
          value
            ? { 'common.isDarkTheme': true, 'common.isAutoTheme': false }
            : { 'common.isDarkTheme': false }
        )
        void getTheme().then((theme) => {
          if (theme.id === themeState.theme.id && theme.isDark === themeState.theme.isDark) return
          void applyTheme(theme)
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
