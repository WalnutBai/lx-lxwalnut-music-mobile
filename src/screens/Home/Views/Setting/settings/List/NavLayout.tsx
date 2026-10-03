import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'

type UILayout = 'v1' | 'v2' | 'v3' | 'v4'

const LAYOUT_OPTIONS = [
  {
    value: 'v1',
    labelKey: 'setting_list_ui_layout_v1',
    descKey: 'setting_list_ui_layout_v1_desc',
  },
  {
    value: 'v2',
    labelKey: 'setting_list_ui_layout_v2',
    descKey: 'setting_list_ui_layout_v2_desc',
  },
  {
    value: 'v3',
    labelKey: 'setting_list_ui_layout_v3',
    descKey: 'setting_list_ui_layout_v3_desc',
  },
  {
    value: 'v4',
    labelKey: 'setting_list_ui_layout_v4',
    descKey: 'setting_list_ui_layout_v4_desc',
  },
] satisfies ReadonlyArray<{
  value: UILayout
  labelKey: keyof Message
  descKey: keyof Message
}>

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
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
            check={currentLayout === option.value}
            onChange={() => handleLayoutChange(option.value)}
          >
            <View style={styles.optionText}>
              <Text>{t(option.labelKey)}</Text>
              <Text size={12} color={theme['c-font-label']}>
                {t(option.descKey)}
              </Text>
            </View>
          </CheckBoxItem>
        ))}
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  layoutTitle: {
    gap: 8,
  },
  optionText: {
    flexShrink: 1,
    gap: 2,
  },
})
