import { memo, useMemo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { setDesktopLyricTextPosition } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'
import AlignRow from './AlignRow'

type X_TYPE = LX.AppSetting['desktopLyric.textPosition.x']

const X_LIST = ['left', 'center', 'right'] as const

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const x = useSettingValue('desktopLyric.textPosition.x')
  const options = useMemo(
    () => X_LIST.map((id) => ({ id, label: t(`setting_lyric_desktop_text_x_${id}`) })),
    [t]
  )

  const setPosition = (id: X_TYPE) => {
    void setDesktopLyricTextPosition(id, null).then(() => {
      updateSetting({ 'desktopLyric.textPosition.x': id })
    })
  }

  return (
    <AlignRow
      label={t('setting_lyric_desktop_text_x')}
      labelEn="Align X"
      options={options}
      activeId={x}
      last={last}
      onSelect={(id) => {
        setPosition(id as X_TYPE)
      }}
    />
  )
})
