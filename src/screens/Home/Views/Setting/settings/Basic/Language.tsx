import { memo, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import type { I18n } from '@/lang'
import { useI18n, langList } from '@/lang'
import { setLanguage } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

const useActive = (id: I18n['locale']) => {
  const activeLangId = useSettingValue('common.langId')
  const isActive = useMemo(() => activeLangId == id, [activeLangId, id])
  return isActive
}

const Item = ({ id, name }: { id: I18n['locale']; name: string }) => {
  const isActive = useActive(id)
  // const [toggleCheckBox, setToggleCheckBox] = useState(false)
  return (
    <CheckBox
      marginRight={8}
      check={isActive}
      label={name}
      onChange={() => {
        setLanguage(id)
      }}
      need
    />
  )
}

export default memo(() => {
  const t = useI18n()

  return (
    <View style={styles.row}>
      <Text style={styles.title} numberOfLines={1}>
        {t('setting_basic_lang')}
      </Text>
      <View style={styles.list}>
        {langList.map(({ locale, name }) => (
          <Item name={name} id={locale} key={locale} />
        ))}
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 25,
    marginBottom: 18,
  },
  title: {
    marginLeft: -10,
    marginRight: 14,
  },
  list: {
    flexDirection: 'row',
    flexShrink: 0,
  },
})
