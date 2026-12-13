import { useMemo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import AlignRow from './AlignRow'

type Align_Type = LX.AppSetting['playDetail.style.align']

const ALIGN_LIST = ['left', 'center', 'right'] as const

export default () => {
  const t = useI18n()
  const align = useSettingValue('playDetail.style.align')
  const options = useMemo(
    () => ALIGN_LIST.map((id) => ({ id, label: t(`play_detail_setting_lrc_align_${id}`) })),
    [t]
  )

  return (
    <AlignRow
      label={t('play_detail_setting_lrc_align')}
      en="lyric align"
      options={options}
      activeId={align}
      onSelect={(id) => {
        updateSetting({ 'playDetail.style.align': id as Align_Type })
      }}
    />
  )
}
