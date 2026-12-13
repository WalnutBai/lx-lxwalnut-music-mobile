import { memo, useMemo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { setDesktopLyricTextPosition } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'
import AlignRow from './AlignRow'

type Y_TYPE = LX.AppSetting['desktopLyric.textPosition.y']

const Y_LIST = ['top', 'center', 'bottom'] as const

export default memo(({ last = false }: { last?: boolean }) => {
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

  return (
    <AlignRow
      label={t('setting_lyric_desktop_text_y')}
      labelEn="Align Y"
      options={options}
      activeId={y}
      last={last}
      onSelect={(id) => {
        setPosition(id as Y_TYPE)
      }}
    />
  )
})
