import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const forceDoubleRefresh = useSettingValue('list.forceDoubleRefresh')
  const setForceDoubleRefresh = (forceDoubleRefresh: boolean) => {
    requestAnimationFrame(() => {
      updateSetting({ 'list.forceDoubleRefresh': forceDoubleRefresh })
    })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={forceDoubleRefresh}
        onChange={setForceDoubleRefresh}
        label={t('setting_list_force_double_refresh')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
