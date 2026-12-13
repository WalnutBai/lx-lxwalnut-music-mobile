import { memo } from 'react'

import { useI18n } from '@/lang'
import ToggleRow from './ToggleRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()

  return (
    <ToggleRow
      settingKey="common.splitLeaderboard"
      label={t('setting_basic_split_leaderboard')}
      last={last}
    />
  )
})
