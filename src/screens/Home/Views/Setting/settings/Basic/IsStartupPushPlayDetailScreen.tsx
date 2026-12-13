import { memo } from 'react'

import { useI18n } from '@/lang'
import ToggleRow from './ToggleRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()

  return (
    <ToggleRow
      settingKey="player.startupPushPlayDetailScreen"
      label={t('setting_basic_startup_push_play_detail_screen')}
      last={last}
    />
  )
})
