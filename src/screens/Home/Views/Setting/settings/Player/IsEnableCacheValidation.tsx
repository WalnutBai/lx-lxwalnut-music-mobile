import { memo, useCallback } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const isEnableAudioPreload = useSettingValue('player.isEnableAudioPreload')

  const handleChange = useCallback(
    (val: boolean) => {
      updateSetting({ 'player.enableCacheValidation': val })
      if (val && isEnableAudioPreload) {
        toast(t('setting_play_cache_validation_warning'))
      }
    },
    [isEnableAudioPreload, t]
  )

  return (
    <PlayerSwitch
      settingKey="player.enableCacheValidation"
      labelKey="setting_play_cache_validation"
      last={last}
      onChange={handleChange}
    />
  )
})
