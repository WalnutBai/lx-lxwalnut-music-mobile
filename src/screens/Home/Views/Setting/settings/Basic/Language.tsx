import { memo, useMemo } from 'react'

import { setLanguage } from '@/core/common'
import { langList, useI18n, type I18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'

const LANG_SHORT: Record<string, string> = {
  'zh-cn': '简中',
  'zh-tw': '繁中',
  en: 'EN',
  'en-us': 'EN',
}

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const langId = useSettingValue('common.langId')

  const options = useMemo(
    () =>
      langList.map(({ locale, name }) => ({
        id: locale as string,
        label: LANG_SHORT[locale as string] ?? name,
      })),
    []
  )

  return (
    <AkRow
      label={t('setting_basic_lang')}
      labelEn="LANGUAGE"
      last={last}
      active
      right={
        <AkSeg
          options={options}
          activeId={langId ?? options[0]?.id ?? ''}
          onSelect={(id) => {
            setLanguage(id as I18n['locale'])
          }}
        />
      }
    />
  )
})
