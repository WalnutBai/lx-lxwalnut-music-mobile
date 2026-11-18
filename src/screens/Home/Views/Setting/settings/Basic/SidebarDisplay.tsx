import { memo, useMemo, useRef } from 'react'

import { TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import MultiSelect, {
  type MultiSelectOption,
  type MultiSelectType,
} from '../../components/MultiSelect'
import SubSectionHeading from '../../components/SubSectionHeading'
import { getSidebarDisplayGroups, sidebarMenuLabel } from '@/screens/Home/sidebarNav'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'

const GroupRow = memo(
  ({
    title,
    options,
    summary,
    onToggle,
  }: {
    title: string
    options: MultiSelectOption[]
    summary: string
    onToggle: (id: string) => void
  }) => {
    const { width } = useWindowSize()
    const k = getPageScaleSoft(width)
    const s = (v: number) => Math.round(v * k)
    const selectRef = useRef<MultiSelectType>(null)

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={() => selectRef.current?.show()}
        style={[
          styles.row,
          { minHeight: s(44), paddingHorizontal: s(16), paddingVertical: s(8) },
        ]}
      >
        <Text style={styles.label}>{title}</Text>
        <View pointerEvents="none">
          <MultiSelect
            ref={selectRef}
            options={options}
            summary={summary}
            onToggle={onToggle}
            minWidth={150}
          />
        </View>
      </TouchableOpacity>
    )
  }
)

GroupRow.displayName = 'SidebarGroupRow'

export default memo(() => {
  const t = useI18n()
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')

  const rows = useMemo(
    () =>
      getSidebarDisplayGroups(splitLeaderboard).map((group) => {
        const options = group.items.map(
          (item): MultiSelectOption => ({
            id: item.id,
            label: t(sidebarMenuLabel(item.id)),
            checked: navStatus[item.id as LX.SidebarToggleId] ?? true,
          })
        )
        const checked = options.filter((option) => option.checked)
        const summary =
          checked.length === options.length
            ? t('setting_online_modules_all')
            : checked.length === 0
              ? t('setting_online_modules_none')
              : checked.map((option) => option.label).join('、')
        return { key: group.key, title: t(group.title), options, summary }
      }),
    [navStatus, splitLeaderboard, t]
  )

  const toggle = (id: string) => {
    const key = id as LX.SidebarToggleId
    updateSetting({ 'common.navStatus': { ...navStatus, [key]: !(navStatus[key] ?? true) } })
  }

  return (
    <View>
      <SubSectionHeading title={t('setting_basic_sidebar_display')} />
      {rows.map(({ key, title, options, summary }) => (
        <GroupRow
          key={key}
          title={title}
          options={options}
          summary={summary}
          onToggle={toggle}
        />
      ))}
    </View>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    flexShrink: 1,
  },
})
