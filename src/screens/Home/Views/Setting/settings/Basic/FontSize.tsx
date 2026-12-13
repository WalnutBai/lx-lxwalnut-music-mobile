import { memo, useMemo } from 'react'

import { useI18n } from '@/lang'
import { setFontSize } from '@/core/common'
import { useFontSize } from '@/store/common/hook'
import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'

const LIST = [
  { size: 0.8, name: 'setting_basic_font_size_80' },
  { size: 0.9, name: 'setting_basic_font_size_90' },
  { size: 1, name: 'setting_basic_font_size_100' },
  { size: 1.1, name: 'setting_basic_font_size_110' },
] as const

type SIZE_TYPE = (typeof LIST)[number]['size']

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const fontSize = useFontSize()

  const options = useMemo(
    () => LIST.map((item) => ({ id: String(item.size), label: t(item.name) })),
    [t]
  )

  return (
    <AkRow
      label={t('setting_basic_font_size')}
      last={last}
      right={
        <AkSeg
          options={options}
          activeId={String(fontSize)}
          onSelect={(id) => {
            setFontSize(Number(id) as SIZE_TYPE)
          }}
        />
      }
    />
  )
})
