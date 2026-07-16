import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isShowNeteaseExtraInfo = useSettingValue('list.isShowNeteaseExtraInfo')
  const setShowNeteaseExtraInfo = (val: boolean) => {
    requestAnimationFrame(() => {
      updateSetting({ 'list.isShowNeteaseExtraInfo': val })
    })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isShowNeteaseExtraInfo}
        onChange={setShowNeteaseExtraInfo}
        label={t('setting_list_show_netease_extra_info')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
