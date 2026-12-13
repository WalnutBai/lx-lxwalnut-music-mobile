import { useMemo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import AlignRow from './AlignRow'

type Align_Type = LX.AppSetting['playDetail.style.miniLyricAlign']

const ALIGN_LIST = ['left', 'center', 'right'] as const

export default () => {
  const t = useI18n()
  const align = useSettingValue('playDetail.style.miniLyricAlign')
  const options = useMemo(
    () =>
      ALIGN_LIST.map((id) => ({
        id,
        label: t(`play_detail_setting_mini_lrc_align_${id}`),
      })),
    [t]
  )

  return (
    <AlignRow
      label={t('play_detail_setting_mini_lrc_align')}
      en="mini align"
      options={options}
      activeId={align}
      onSelect={(id) => {
        updateSetting({ 'playDetail.style.miniLyricAlign': id as Align_Type })
      }}
    />
  )
}
