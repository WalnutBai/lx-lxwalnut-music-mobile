import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const isSidebarFollowCustomTheme = useSettingValue('theme.sidebarFollowCustomTheme')
  const setIsSidebarFollowCustomTheme = (isSidebarFollowCustomTheme: boolean) => {
    updateSetting({ 'theme.sidebarFollowCustomTheme': isSidebarFollowCustomTheme })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isSidebarFollowCustomTheme}
        label={t('setting_basic_theme_sidebar_follow_custom_theme')}
        onChange={setIsSidebarFollowCustomTheme}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
