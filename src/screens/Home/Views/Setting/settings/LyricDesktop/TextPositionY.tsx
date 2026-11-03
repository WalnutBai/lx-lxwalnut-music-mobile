import { memo, useMemo } from 'react'

import SelectRow from '../../components/SelectRow'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { setDesktopLyricTextPosition } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'

type Y_TYPE = LX.AppSetting['desktopLyric.textPosition.y']

const Y_LIST = ['top', 'center', 'bottom'] as const

export default memo(() => {
  const t = useI18n()
  const y = useSettingValue('desktopLyric.textPosition.y')
  const options = useMemo(
    () => Y_LIST.map((id) => ({ id, label: t(`setting_lyric_desktop_text_y_${id}`) })),
    [t]
  )

  const setPosition = (id: Y_TYPE) => {
    void setDesktopLyricTextPosition(null, id).then(() => {
      updateSetting({ 'desktopLyric.textPosition.y': id })
    })
  }

  // 整行可点（2026-11-03：同上）
  return (
    <SelectRow
      label={t('setting_lyric_desktop_text_y')}
      options={options}
      activeId={y}
      onSelect={(id) => setPosition(id as Y_TYPE)}
      minWidth={120}
    />
  )
})
