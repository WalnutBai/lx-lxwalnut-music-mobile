import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isOldPlayerStyle = useSettingValue('player.isOldPlayerStyle')
  const setIsOldPlayerStyle = (isOldPlayerStyle: boolean) => {
    updateSetting({ 'player.isOldPlayerStyle': isOldPlayerStyle })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isOldPlayerStyle}
        label={t('setting_basic_restore_old_player_style')}
        onChange={setIsOldPlayerStyle}
        helpDesc={t('setting_basic_restore_old_player_style_tip')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
