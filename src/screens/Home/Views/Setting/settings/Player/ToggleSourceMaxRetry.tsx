import { memo, useCallback, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import PlayerNumberField from './PlayerNumberField'

const MAX_RETRY = 5

const toRetry = (text: string) => {
  const value = parseInt(text)
  if (Number.isNaN(value) || value <= 0) return 0
  return Math.min(value, MAX_RETRY)
}

export default memo(() => {
  const t = useI18n()
  const isEnableAutoToggleSource = useSettingValue('player.enableAutoToggleSource')
  const toggleSourceMaxRetry = useSettingValue('player.toggleSourceMaxRetry')

  const retry = useMemo(() => {
    const capped = Math.min(toggleSourceMaxRetry, MAX_RETRY)
    return capped > 0 ? String(capped) : ''
  }, [toggleSourceMaxRetry])

  const commit = useCallback(
    (text: string) => {
      const next = toRetry(text)
      if (toggleSourceMaxRetry === next) return
      updateSetting({ 'player.toggleSourceMaxRetry': next })
      toast(t('setting_play_toggle_source_max_retry_tip'))
    },
    [t, toggleSourceMaxRetry]
  )

  return (
    <PlayerNumberField
      label={t('setting_play_toggle_source_max_retry')}
      value={retry}
      onCommit={commit}
      suffix={`/ ${MAX_RETRY}`}
      disabled={!isEnableAutoToggleSource}
    />
  )
})
