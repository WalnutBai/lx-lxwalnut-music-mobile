import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const followGlobal = useSettingValue('theme.sidebarFollowGlobal')

  const setFollowGlobal = (value: boolean) => {
    updateSetting({ 'theme.sidebarFollowGlobal': value })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={followGlobal}
        label={t('setting_basic_theme_sidebar_follow_global')}
        onChange={setFollowGlobal}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
