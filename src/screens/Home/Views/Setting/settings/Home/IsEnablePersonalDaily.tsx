import { memo, useEffect, useState } from 'react'

import SwitchItem from '../../components/SwitchItem'
import {
  isPersonalDailyEnabled,
  setPersonalDailyEnabled,
  subscribePersonalDailyEnabled,
} from '@/features/personal-daily/core/deps'

export default memo(({ last = false }: { last?: boolean }) => {
  const [enabled, setEnabled] = useState(false)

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

  return (
    <SwitchItem
      label="私人甄选"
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
