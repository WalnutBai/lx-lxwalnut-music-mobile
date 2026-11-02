import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle, toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useSidebarFollowCustomTheme, useTheme } from '@/store/theme/hook'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('theme.gradientBg')
  const theme = useTheme()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const isCustomTheme = useSidebarFollowCustomTheme()

  const handleChange = (gradientBg: boolean) => {
    if (!gradientBg) {
      updateSetting({ 'theme.gradientBg': false })
      return
    }
    if (!isCustomTheme) toast(t('setting_basic_theme_gradient_bg_not_custom'))
    else if (!customBgPicPath && !theme['bg-image'] && !theme['bg-image-landscape']) {
      toast(t('setting_basic_theme_gradient_bg_no_bg'))
    }
    updateSetting({ 'theme.gradientBg': true, 'theme.dynamicBgGlobal': false })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label={t('setting_basic_theme_gradient_bg')}
        onChange={handleChange}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
