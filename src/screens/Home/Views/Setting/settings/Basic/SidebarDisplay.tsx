import { memo, useMemo, useState } from 'react'
import { View } from 'react-native'

import { useI18n } from '@/lang'
import { getSidebarDisplayGroups, sidebarMenuLabel } from '@/screens/Home/sidebarNav'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import Section from '../../components/Section'
import AkSeg from '../../prts/AkSeg'
import { useAk } from '../../prts/useAk'
import DrillCell from './DrillCell'

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const [activeKey, setActiveKey] = useState<string | null>(null)

  const rows = useMemo(
    () =>
      getSidebarDisplayGroups(splitLeaderboard).map((group) => {
        const options = group.items.map((item) => ({
          id: item.id,
          label: t(sidebarMenuLabel(item.id)),
          checked: navStatus[item.id as LX.SidebarToggleId] ?? true,
        }))
        return {
          key: group.key,
          title: t(group.title),
          options,
          checkedCount: options.filter((o) => o.checked).length,
        }
      }),
    [navStatus, splitLeaderboard, t]
  )

  const toggle = (id: string) => {
    const key = id as LX.SidebarToggleId
    updateSetting({ 'common.navStatus': { ...navStatus, [key]: !(navStatus[key] ?? true) } })
  }

  const tabOptions = useMemo(
    () => rows.map((row) => ({ id: row.key, label: row.title })),
    [rows]
  )
  const activeRow = rows.find((row) => row.key === activeKey) ?? rows[0]

  return (
    <Section
      title={t('setting_basic_sidebar_display')}
      index="03"
      count={3}
      sectionId="setting_basic_sidebar"
    >
      <View style={{ paddingHorizontal: s(12), paddingTop: s(8), paddingBottom: s(4) }}>
        <AkSeg
          options={tabOptions}
          activeId={activeRow?.key}
          onSelect={setActiveKey}
          plain
          fontSize={13}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {activeRow?.options.map((opt, i) => (
          <DrillCell
            key={opt.id}
            label={opt.label}
            value={opt.checked}
            odd={i % 2 === 0}
            onChange={() => {
              toggle(opt.id)
            }}
          />
        ))}
      </View>
    </Section>
  )
})
