import { memo, useMemo, useState } from 'react'

import { useI18n } from '@/lang'
import { getSidebarDisplayGroups, sidebarMenuLabel } from '@/screens/Home/sidebarNav'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import Section from '../../components/Section'
import DrillRow from './DrillRow'
import DrillCell from './DrillCell'

const GROUP_EN: Record<string, string> = {
  discover: 'DISCOVER',
  library: 'LIBRARY',
  tools: 'TOOLS',
}

const ITEM_EN: Record<string, string> = {
  nav_love: 'HOME',
  nav_search: 'SEARCH',
  nav_top: 'BOARD',
  nav_plaza_songlist: 'PLAYLIST',
  nav_local_music: 'LOCAL',
  nav_onedrive: 'DRIVE',
  nav_my_playlist: 'MINE',
  nav_xiaoai: 'XIAOAI',
  nav_download: 'DOWNLOAD',
  nav_plugin_manage: 'PLUGIN',
  nav_theme: 'THEME',
  visualizer: 'VISUAL',
}

export default memo(() => {
  const t = useI18n()
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const [expanded, setExpanded] = useState<string | null>(null)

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

  return (
    <Section
      title={t('setting_basic_sidebar_display')}
      titleEn="SIDEBAR"
      index="03"
      count={3}
      sectionId="setting_basic_sidebar"
    >
      {rows.map((row, index) => (
        <DrillRow
          key={row.key}
          label={row.title}
          labelEn={GROUP_EN[row.key]}
          count={row.checkedCount}
          total={row.options.length}
          expanded={expanded === row.key}
          onToggle={() => setExpanded(expanded === row.key ? null : row.key)}
          last={index === rows.length - 1}
        >
          {row.options.map((opt, i) => (
            <DrillCell
              key={opt.id}
              label={opt.label}
              labelEn={ITEM_EN[opt.id]}
              value={opt.checked}
              odd={i % 2 === 0}
              onChange={() => {
                toggle(opt.id)
              }}
            />
          ))}
        </DrillRow>
      ))}
    </Section>
  )
})
