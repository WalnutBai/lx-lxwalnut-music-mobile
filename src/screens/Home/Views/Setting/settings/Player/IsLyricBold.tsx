import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isLyricBold = useSettingValue('player.isLyricBold')
  const setIsLyricBold = (isLyricBold: boolean) => {
    updateSetting({ 'player.isLyricBold': isLyricBold })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isLyricBold}
        onChange={setIsLyricBold}
        label={t('setting_play_lyric_bold')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
