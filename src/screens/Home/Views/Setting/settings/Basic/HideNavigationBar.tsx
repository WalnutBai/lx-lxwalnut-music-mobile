import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const hideNavigationBar = useSettingValue('common.hideNavigationBar')
  const hideStatusBar = useSettingValue('common.hideStatusBar')

  const setHideNavigationBar = useCallback((value: boolean) => {
    updateSetting({ 'common.hideNavigationBar': value })
  }, [])

  const setHideStatusBar = useCallback((value: boolean) => {
    updateSetting({ 'common.hideStatusBar': value })
  }, [])

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={hideNavigationBar}
        label={t('setting_other_hide_navigation_bar')}
        onChange={setHideNavigationBar}
      />
      <CheckBoxItem
        check={hideStatusBar}
        label={t('setting_other_hide_status_bar')}
        onChange={setHideStatusBar}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
