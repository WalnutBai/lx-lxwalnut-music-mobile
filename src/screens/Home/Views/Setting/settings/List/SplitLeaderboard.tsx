import { memo } from 'react'

import CheckBoxItem from '../../components/CheckBoxItem'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const split = useSettingValue('common.splitLeaderboard')

  return (
    <CheckBoxItem
      check={split}
      label={t('setting_basic_split_leaderboard')}
      onChange={(enabled) => {
        updateSetting({ 'common.splitLeaderboard': enabled })
      }}
    />
  )
})
