import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()

  return (
    <PlayerSwitch
      settingKey="player.isEnableAudioPreload"
      labelKey="setting_play_audio_preload"
      last={last}
      onChange={(next) => {
        updateSetting({ 'player.isEnableAudioPreload': next })
        toast(t('setting_play_audio_preload_tip'))
      }}
    />
  )
})
