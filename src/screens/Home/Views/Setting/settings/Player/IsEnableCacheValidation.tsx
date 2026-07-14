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

  const setEnableCacheValidation = useCallback((val: boolean) => {
    updateSetting({ 'player.enableCacheValidation': val })
    // 仅在用户主动开启「启用URL缓存」且同时开启了音频预加载时给出建议，
    // 避免组件因区块展开/折叠而 mount 时误触发 toast
    if (val && isEnableAudioPreload) {
      toast(t('setting_play_cache_validation_warning'))
    }
  }, [isEnableAudioPreload, t])

  return (
    <CheckBoxItem
      check={isEnableCacheValidation}
      label={t('setting_play_cache_validation')}
      helpDesc={t('setting_play_cache_validation_desc')}
      onChange={setEnableCacheValidation}
    />
  )
})
