import { useCallback, useMemo } from 'react'

import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'
import CheckBox from '@/components/common/CheckBox'

type BgStyle_Type = LX.AppSetting['playDetail.bgStyle']

export default ({
  id = 'trueGaussianGradient',
  inline = false,
}: {
  id?: BgStyle_Type
  inline?: boolean
} = {}) => {
  const t = useI18n()
  const currentBgStyle = useSettingValue('playDetail.bgStyle')
  const isActive = useMemo(() => currentBgStyle === id, [currentBgStyle, id])

  const setBgStyle = useCallback(() => {
    updateSetting({ 'playDetail.bgStyle': id })
  }, [id])

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isActive}
          label={t(`play_detail_setting_bg_style_${id}`)}
          onChange={setBgStyle}
          need
        />
      </View>
    </View>
  )
}
