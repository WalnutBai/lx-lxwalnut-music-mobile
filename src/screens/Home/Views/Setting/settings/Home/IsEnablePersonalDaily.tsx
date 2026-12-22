import { memo, useEffect, useState } from 'react'

import { useI18n } from '@/lang'
import SwitchItem from '../../components/SwitchItem'
import {
  getPersonalDailyEnabledCached,
  isPersonalDailyEnabled,
  setPersonalDailyEnabled,
  subscribePersonalDailyEnabled,
} from '@/features/personal-daily/core/deps'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(() => getPersonalDailyEnabledCached())

  useEffect(() => {
    let active = true
    void isPersonalDailyEnabled().then((value) => {
      if (active) setEnabled(value)
    })
    const unsubscribe = subscribePersonalDailyEnabled((value) => {
      if (active) setEnabled(value)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (enabled == null) return null

  return (
    <SwitchItem
      label={t('setting_home_personal_daily')}
      labelEn="daily"
      value={enabled}
      last={last}
      onChange={(next) => {
        setEnabled(next)
        void setPersonalDailyEnabled(next)
      }}
    />
  )
})
