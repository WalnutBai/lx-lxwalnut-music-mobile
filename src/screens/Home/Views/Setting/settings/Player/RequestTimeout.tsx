import { memo, useCallback, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import PlayerNumberField from './PlayerNumberField'

const parseTimeout = (raw: string) => {
  const value = parseInt(raw)
  if (Number.isNaN(value) || value <= 0) return ''
  return String(value)
}

export default memo(() => {
  const t = useI18n()
  const mainProcessTimeout = useSettingValue('player.mainProcessTimeout')

  const timeout = useMemo(() => parseTimeout(mainProcessTimeout), [mainProcessTimeout])

  const commit = useCallback(
    (text: string) => {
      const next = parseTimeout(text)
      if (mainProcessTimeout === next) return
      updateSetting({ 'player.mainProcessTimeout': next })
    },
    [mainProcessTimeout]
  )

  return (
    <PlayerNumberField
      label={t('setting_play_main_process_timeout')}
      value={timeout}
      onCommit={commit}
      suffix="SEC"
    />
  )
})
