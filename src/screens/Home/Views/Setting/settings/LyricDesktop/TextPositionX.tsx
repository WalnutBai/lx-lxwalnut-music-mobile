import { memo, useMemo } from 'react'

import { View } from 'react-native'

import Select from '../../components/Select'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { setDesktopLyricTextPosition } from '@/core/desktopLyric'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { updateSetting } from '@/core/common'

type X_TYPE = LX.AppSetting['desktopLyric.textPosition.x']

const X_LIST = ['left', 'center', 'right'] as const

export default memo(() => {
  const t = useI18n()
  const x = useSettingValue('desktopLyric.textPosition.x')
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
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
    <View style={[styles.row, { paddingLeft: Math.round(16 * k) }]}>
      <Text style={styles.label}>{t('setting_lyric_desktop_text_x')}</Text>
      <Select
        options={options}
        activeId={x}
        onSelect={(id) => setPosition(id as X_TYPE)}
        minWidth={120}
      />
    </View>
  )
})

const styles = createStyle({
  row: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    flexShrink: 1,
  },
})
