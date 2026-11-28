import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()

  return (
    <View style={styles.content}>
      <ToggleSettingItem
        settingKey="player.isEnableAudioPreload"
        label="setting_play_audio_preload"
        onChange={(next) => {
          updateSetting({ 'player.isEnableAudioPreload': next })
          toast(t('setting_play_audio_preload_tip'))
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
