import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'

type UILayout = 'v1' | 'v2' | 'v3'

const LAYOUT_OPTIONS: { value: UILayout; labelKey: string }[] = [
  { value: 'v1', labelKey: 'setting_list_ui_layout_v1' },
  { value: 'v2', labelKey: 'setting_list_ui_layout_v2' },
  { value: 'v3', labelKey: 'setting_list_ui_layout_v3' },
]

export default memo(() => {
  const t = useI18n()
  const currentLayout = useSettingValue('list.uiLayout')

  const handleLayoutChange = useCallback((value: UILayout) => {
    updateSetting({ 'list.uiLayout': value })
  }, [])

  return (
    <SubTitle title={t('setting_list_nav_layout')}>
      <View style={styles.layoutTitle}>
        {LAYOUT_OPTIONS.map((option) => (
          <CheckBoxItem
            key={option.value}
            label={t(option.labelKey as any)}
            check={currentLayout === option.value}
            onChange={() => handleLayoutChange(option.value)}
          />
        ))}
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  layoutTitle: {
    gap: 8,
  },
})
