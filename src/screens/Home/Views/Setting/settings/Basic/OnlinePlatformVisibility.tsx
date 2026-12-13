import { memo, useMemo, useState } from 'react'

import { ONLINE_PLATFORMS, PLATFORM_MODULES } from '@/core/onlineVisibility'
import { updateSetting } from '@/core/common'
import { useI18n, type Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import Section from '../../components/Section'
import DrillRow from './DrillRow'
import DrillCell from './DrillCell'

const PLATFORM_LABEL: Record<LX.OnlinePlatformId, keyof Message> = {
  kw: 'source_kw',
  kg: 'source_kg',
  tx: 'source_tx',
  wy: 'source_wy',
  mg: 'source_mg',
  qs: 'source_qs',
  bilibili: 'source_bilibili',
}

const PLATFORM_EN: Record<LX.OnlinePlatformId, string> = {
  kw: 'KUWO',
  kg: 'KUGOU',
  tx: 'QQ',
  wy: 'NETEASE',
  mg: 'MIGU',
  qs: 'SODA',
  bilibili: 'BILI',
}

const MODULE_LABEL: Record<LX.OnlineModuleKey, keyof Message> = {
  home: 'setting_online_module_home',
  songlist: 'setting_online_module_songlist',
  leaderboard: 'setting_online_module_leaderboard',
  search: 'setting_online_module_search',
}

const MODULE_EN: Record<LX.OnlineModuleKey, string> = {
  home: 'HOME',
  songlist: 'PLAYLIST',
  leaderboard: 'BOARD',
  search: 'SEARCH',
}

export default memo(() => {
  const t = useI18n()
  const visibility = useSettingValue('online.platformVisibility')
  const [expanded, setExpanded] = useState<LX.OnlinePlatformId | null>(null)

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

  return (
    <Section
      title={t('setting_online_platform_visibility')}
      titleEn="PLATFORMS"
      index="04"
      count={7}
      sectionId="setting_basic_platforms"
    >
      {rows.map((row, index) => (
        <DrillRow
          key={row.source}
          label={t(PLATFORM_LABEL[row.source])}
          labelEn={PLATFORM_EN[row.source]}
          count={row.checkedCount}
          total={row.options.length}
          expanded={expanded === row.source}
          onToggle={() => setExpanded(expanded === row.source ? null : row.source)}
          last={index === rows.length - 1}
        >
          {row.options.map((opt, i) => (
            <DrillCell
              key={opt.id}
              label={opt.label}
              labelEn={MODULE_EN[opt.id as LX.OnlineModuleKey]}
              value={opt.checked}
              odd={i % 2 === 0}
              onChange={() => {
                toggle(row.source, opt.id)
              }}
            />
          ))}
        </DrillRow>
      ))}
    </Section>
  )
})
