import { memo, useCallback } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isEnableCacheValidation = useSettingValue('player.enableCacheValidation')
  const isEnableAudioPreload = useSettingValue('player.isEnableAudioPreload')

  const setEnableCacheValidation = useCallback(
    (val: boolean) => {
      updateSetting({ 'player.enableCacheValidation': val })
      if (val && isEnableAudioPreload) {
        toast(t('setting_play_cache_validation_warning'))
      }
    },
    [isEnableAudioPreload, t]
  )

  return (
    <CheckBoxItem
      check={isEnableCacheValidation}
      label={t('setting_play_cache_validation')}
      onChange={setEnableCacheValidation}
    />
  )
})
