import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const startupPushPlayDetailScreen = useSettingValue('player.startupPushPlayDetailScreen')

  return (
    <CheckBoxItem
      check={startupPushPlayDetailScreen}
      label={t('setting_basic_startup_push_play_detail_screen')}
      onChange={(startupPushPlayDetailScreen) => {
        updateSetting({ 'player.startupPushPlayDetailScreen': startupPushPlayDetailScreen })
      }}
    />
  )
})
