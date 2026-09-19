import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isOldMyListUI = useSettingValue('list.isOldMyListUI')
  const setIsOldMyListUI = (isOldMyListUI: boolean) => {
    updateSetting({ 'list.isOldMyListUI': isOldMyListUI })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isOldMyListUI}
        label={t('setting_list_is_old_my_list_ui')}
        onChange={setIsOldMyListUI}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
