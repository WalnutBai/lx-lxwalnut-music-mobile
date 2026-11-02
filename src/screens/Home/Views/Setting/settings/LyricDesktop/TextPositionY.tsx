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

type Y_TYPE = LX.AppSetting['desktopLyric.textPosition.y']

const Y_LIST = ['top', 'center', 'bottom'] as const

export default memo(() => {
  const t = useI18n()
  const y = useSettingValue('desktopLyric.textPosition.y')
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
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
    <View style={[styles.row, { paddingLeft: Math.round(16 * k) }]}>
      <Text style={styles.label}>{t('setting_lyric_desktop_text_y')}</Text>
      <Select
        options={options}
        activeId={y}
        onSelect={(id) => setPosition(id as Y_TYPE)}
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
