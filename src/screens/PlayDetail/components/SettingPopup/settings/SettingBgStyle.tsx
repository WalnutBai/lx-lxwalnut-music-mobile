import { useMemo } from 'react'

import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'
import CheckBox from '@/components/common/CheckBox'

type BgStyle_Type = LX.AppSetting['playDetail.bgStyle']

const BG_STYLE_LIST = ['gradient', 'blur', 'trueGaussianGradient'] as const

const useActive = (id: BgStyle_Type) => {
  const x = useSettingValue('playDetail.bgStyle')
  const isActive = useMemo(() => x == id, [x, id])
  return isActive
}

const Item = ({
  id,
  name,
  change,
}: {
  id: BgStyle_Type
  name: string
  change: (id: BgStyle_Type) => void
}) => {
  const isActive = useActive(id)
  return (
    <CheckBox
      marginBottom={3}
      check={isActive}
      label={name}
      onChange={() => {
        change(id)
      }}
      need
    />
  )
}

export default () => {
  const t = useI18n()
  const list = useMemo(() => {
    return BG_STYLE_LIST.map((id) => ({ id, name: t(`play_detail_setting_bg_style_${id}`) }))
  }, [t])

  const setBgStyle = (id: BgStyle_Type) => {
    updateSetting({ 'playDetail.bgStyle': id })
  }

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_bg_style')}</Text>
      <View style={styles.content}>
        <View style={styles.list}>
          {list.map(({ id, name }) => (
            <Item name={name} id={id} key={id} change={setBgStyle} />
          ))}
        </View>
      </View>
    </View>
  )
}
