import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { applyTheme } from '@/core/theme'
import themeState from '@/store/theme/state'
import { getTheme } from '@/theme/themes'
import { createStyle, getIsSupportedAutoTheme } from '@/utils/tools'

const isSupportedAutoTheme = getIsSupportedAutoTheme()

export default memo(() =>
  isSupportedAutoTheme ? (
    <View style={styles.content}>
      <ToggleSettingItem
        settingKey="common.isAutoTheme"
        label="setting_basic_theme_auto_theme"
        onChange={(isAutoTheme) => {
          updateSetting(
            isAutoTheme
              ? { 'common.isAutoTheme': true, 'common.isDarkTheme': false }
              : { 'common.isAutoTheme': false }
          )
          void getTheme().then((theme) => {
            if (theme.id == themeState.theme.id && theme.isDark == themeState.theme.isDark) return
            applyTheme(theme)
          })
        }}
      />
    </View>
  ) : null
)

const styles = createStyle({
  content: {
    marginTop: 5,
    // marginBottom: 5,
  },
})
