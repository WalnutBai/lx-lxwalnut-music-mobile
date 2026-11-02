import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('theme.dynamicBgGlobal')

  const handleChange = (value: boolean) => {
    if (value) {
      updateSetting({ 'theme.dynamicBgGlobal': true, 'theme.gradientBg': false })
      return
    }
    updateSetting({ 'theme.dynamicBgGlobal': false })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label={t('setting_basic_theme_dynamic_bg_global')}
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
