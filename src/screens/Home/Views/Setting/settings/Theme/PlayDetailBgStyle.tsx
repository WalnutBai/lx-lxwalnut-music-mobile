import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const bgStyle = useSettingValue('playDetail.bgStyle')

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={bgStyle === 'trueGaussianGradient'}
        need
        label={t('play_detail_setting_bg_style_trueGaussianGradient')}
        onChange={(enable) => {
          if (enable) updateSetting({ 'playDetail.bgStyle': 'trueGaussianGradient' })
        }}
      />
      <CheckBoxItem
        check={bgStyle === 'global'}
        need
        label={t('play_detail_setting_bg_style_global')}
        onChange={(enable) => {
          if (enable) updateSetting({ 'playDetail.bgStyle': 'global' })
        }}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
