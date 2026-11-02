import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const homePageScroll = useSettingValue('common.homePageScroll')

  return (
    <CheckBoxItem
      check={homePageScroll}
      label={t('setting_basic_home_page_scroll')}
      onChange={(homePageScroll) => {
        updateSetting({ 'common.homePageScroll': homePageScroll })
      }}
    />
  )
})
