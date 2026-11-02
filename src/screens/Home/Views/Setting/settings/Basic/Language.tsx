import { memo, useMemo } from 'react'

import SelectItem from '../../components/SelectItem'
import type { I18n } from '@/lang'
import { useI18n, langList } from '@/lang'
import { setLanguage } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const langId = useSettingValue('common.langId')

  const options = useMemo(
    () => langList.map(({ locale, name }) => ({ id: locale, label: name })),
    []
  )

  return (
    <SelectItem
      label={t('setting_basic_lang')}
      options={options}
      activeId={langId ?? ''}
      onSelect={(id) => {
        setLanguage(id as I18n['locale'])
      }}
    />
  )
})
