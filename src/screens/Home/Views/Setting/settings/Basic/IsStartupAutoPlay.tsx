import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const startupAutoPlay = useSettingValue('player.startupAutoPlay')

  return (
    <CheckBoxItem
      check={startupAutoPlay}
      label={t('setting_basic_startup_auto_play')}
      onChange={(startupAutoPlay) => {
        updateSetting({ 'player.startupAutoPlay': startupAutoPlay })
      }}
    />
  )
})
