import { memo } from 'react'

import { useI18n } from '@/lang'
import ToggleRow from './ToggleRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()

  return (
    <ToggleRow
      settingKey="player.startupAutoPlay"
      label={t('setting_basic_startup_auto_play')}
      last={last}
    />
  )
})
