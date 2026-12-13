import { memo } from 'react'

import SwitchItem from '../../components/SwitchItem'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const value = useSettingValue('search.isShowHistorySearch')

  return (
    <SwitchItem
      label={t('setting_search_show_history_search')}
      labelEn="history"
      value={value}
      last={last}
      onChange={(next) => {
        updateSetting({ 'search.isShowHistorySearch': next })
      }}
    />
  )
})
