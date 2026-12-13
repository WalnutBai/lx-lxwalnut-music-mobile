import { memo } from 'react'

import { useI18n } from '@/lang'
import ToggleRow from './ToggleRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()

  return (
    <ToggleRow
      settingKey="common.homePageScroll"
      label={t('setting_basic_home_page_scroll')}
      last={last}
    />
  )
})
