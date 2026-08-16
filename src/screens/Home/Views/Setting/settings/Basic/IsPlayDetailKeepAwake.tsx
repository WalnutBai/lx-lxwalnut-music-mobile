import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isKeepAwake}
        label={t('setting_basic_play_detail_keep_awake')}
        onChange={(value) => updateSetting({ 'playDetail.isKeepAwake': value })}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
