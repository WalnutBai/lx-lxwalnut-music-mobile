import { memo, useCallback } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import PlayerNumberField from './PlayerNumberField'

const MAX_RETRY = 5

export default memo(() => {
  const t = useI18n()
  const isEnableAutoToggleSource = useSettingValue('player.enableAutoToggleSource')
  const toggleSourceMaxRetry = useSettingValue('player.toggleSourceMaxRetry')
  const retry = Math.min(Math.max(toggleSourceMaxRetry, 0), MAX_RETRY)

  const commit = useCallback(
    (value: number) => {
      const next = Math.min(Math.max(value, 0), MAX_RETRY)
      if (retry === next) return
      updateSetting({ 'player.toggleSourceMaxRetry': next })
    },
    [retry]
  )

  return (
    <PlayerNumberField
      label={t('setting_play_toggle_source_max_retry')}
      value={retry}
      min={0}
      max={MAX_RETRY}
      onCommit={commit}
      suffix={`/ ${MAX_RETRY}`}
      disabled={!isEnableAutoToggleSource}
    />
  )
})
