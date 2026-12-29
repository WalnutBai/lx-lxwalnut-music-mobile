import { memo, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { ONLINE_PLATFORMS, PLATFORM_MODULES } from '@/core/onlineVisibility'
import { updateSetting } from '@/core/common'
import { useI18n, type Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import Section from '../../components/Section'
import AkSeg from '../../prts/AkSeg'
import { useAk } from '../../prts/useAk'
import DrillCell from './DrillCell'

const PLATFORM_LABEL: Record<LX.OnlinePlatformId, keyof Message> = {
  kw: 'source_kw',
  kg: 'source_kg',
  tx: 'source_real_tx',
  wy: 'source_wy',
  mg: 'source_mg',
  qs: 'source_qs',
  joox: 'source_joox',
  am: 'source_am',
  bilibili: 'source_bilibili',
}

const MODULE_LABEL: Record<LX.OnlineModuleKey, keyof Message> = {
  home: 'setting_online_module_home',
  songlist: 'setting_online_module_songlist',
  leaderboard: 'setting_online_module_leaderboard',
  search: 'setting_online_module_search',
}

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
  const visibility = useSettingValue('online.platformVisibility')
  const [activeSource, setActiveSource] = useState<LX.OnlinePlatformId | null>(null)

  const rows = useMemo(
    () =>
      ONLINE_PLATFORMS.map((source) => {
        const options = PLATFORM_MODULES[source].map((module) => ({
          id: module,
          label: t(MODULE_LABEL[module]),
          checked: visibility?.[source]?.[module] !== false,
        }))
        return { source, options, checkedCount: options.filter((o) => o.checked).length }
      }),
    [visibility, t]
  )

  const toggle = (source: LX.OnlinePlatformId, module: string) => {
    const key = module as LX.OnlineModuleKey
    const next: LX.OnlinePlatformVisibility = {
      ...visibility,
      [source]: { ...(visibility?.[source] ?? {}), [key]: visibility?.[source]?.[key] === false },
    }
    updateSetting({ 'online.platformVisibility': next })
  }

  const tabOptions = useMemo(
    () => rows.map((row) => ({ id: row.source, label: t(PLATFORM_LABEL[row.source]) })),
    [rows, t]
  )
  const activeRow = rows.find((row) => row.source === activeSource) ?? rows[0]

  return (
    <Section
      title={t('setting_online_platform_visibility')}
      index="04"
      count={7}
      sectionId="setting_basic_platforms"
    >
      <View style={{ paddingTop: s(8), paddingBottom: s(4) }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <View style={{ paddingHorizontal: s(12) }}>
            <AkSeg
              size="sm"
              options={tabOptions}
              activeId={activeRow?.source}
              onSelect={(id) => setActiveSource(id as LX.OnlinePlatformId)}
              plain
              fontSize={13.5}
            />
          </View>
        </ScrollView>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {activeRow?.options.map((opt, i) => (
          <DrillCell
            key={opt.id}
            label={opt.label}
            value={opt.checked}
            odd={i % 2 === 0}
            onChange={() => {
              toggle(activeRow.source, opt.id)
            }}
          />
        ))}
      </View>
    </Section>
  )
})
