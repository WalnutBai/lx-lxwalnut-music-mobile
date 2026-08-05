import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isCoverCircular = useSettingValue('player.isCoverCircular')
  const setCoverCircular = (val: boolean) => {
    updateSetting({ 'player.isCoverCircular': val })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isCoverCircular}
        label={t('setting_player_cover_circular')}
        onChange={setCoverCircular}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
