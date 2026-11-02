import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { applyTheme } from '@/core/theme'
import { getTheme } from '@/theme/themes'
import themeState from '@/store/theme/state'

export default memo(() => {
  const t = useI18n()
  const isDarkTheme = useSettingValue('common.isDarkTheme')

  const setIsDarkTheme = (value: boolean) => {
    updateSetting(
      value
        ? { 'common.isDarkTheme': true, 'common.isAutoTheme': false }
        : { 'common.isDarkTheme': false }
    )
    void getTheme().then((theme) => {
      if (theme.id === themeState.theme.id && theme.isDark === themeState.theme.isDark) return
      void applyTheme(theme)
    })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isDarkTheme}
        label={t('setting_basic_theme_dark_theme')}
        onChange={setIsDarkTheme}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
