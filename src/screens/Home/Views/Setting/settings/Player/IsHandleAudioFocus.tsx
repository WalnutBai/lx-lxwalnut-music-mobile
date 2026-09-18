import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isHandleAudioFocus = useSettingValue('player.isHandleAudioFocus')
  const setAudioMix = (mix: boolean) => {
    updateSetting({ 'player.isHandleAudioFocus': !mix })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={!isHandleAudioFocus}
        onChange={setAudioMix}
        label={t('setting_play_audio_mix')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
