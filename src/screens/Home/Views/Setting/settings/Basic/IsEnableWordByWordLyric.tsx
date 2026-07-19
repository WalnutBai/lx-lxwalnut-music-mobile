import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isEnableWordByWordLyric = useSettingValue('player.isEnableWordByWordLyric')
  const setIsEnableWordByWordLyric = (isEnableWordByWordLyric: boolean) => {
    updateSetting({ 'player.isEnableWordByWordLyric': isEnableWordByWordLyric })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isEnableWordByWordLyric}
        label={t('setting_basic_word_by_word_lyric')}
        onChange={setIsEnableWordByWordLyric}
        helpDesc={t('setting_basic_word_by_word_lyric_tip')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
