import { memo, useCallback } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import PlayerNumberField from './PlayerNumberField'

const MAX_TIMEOUT = 60

const parseTimeout = (raw: string) => {
  const value = parseInt(raw, 10)
  if (Number.isNaN(value) || value <= 0) return 0
  return Math.min(value, MAX_TIMEOUT)
}

export default memo(() => {
  const t = useI18n()
  const mainProcessTimeout = useSettingValue('player.mainProcessTimeout')
  const timeout = parseTimeout(mainProcessTimeout)

  const commit = useCallback(
    (value: number) => {
      const next = Math.min(Math.max(Math.floor(value), 0), MAX_TIMEOUT)
      const nextStr = String(next)
      if (mainProcessTimeout === nextStr) return
      updateSetting({ 'player.mainProcessTimeout': nextStr })
    },
    [mainProcessTimeout]
  )

  return (
    <PlayerNumberField
      label={t('setting_play_main_process_timeout')}
      value={timeout}
      min={0}
      max={MAX_TIMEOUT}
      wrap
      onCommit={commit}
      suffix={`/ ${MAX_TIMEOUT}s`}
    />
  )
})
