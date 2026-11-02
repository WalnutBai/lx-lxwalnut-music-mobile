import { memo, useMemo } from 'react'

import { View } from 'react-native'

import Text from '@/components/common/Text'
import MultiSelect, { type MultiSelectOption } from '../../components/MultiSelect'
import { ONLINE_PLATFORMS, PLATFORM_MODULES } from '@/core/onlineVisibility'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'

const PLATFORM_LABEL: Record<LX.OnlinePlatformId, keyof Message> = {
  kw: 'source_kw',
  kg: 'source_kg',
  tx: 'source_tx',
  wy: 'source_wy',
  mg: 'source_mg',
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
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const visibility = useSettingValue('online.platformVisibility')

  const isVisible = (source: LX.OnlinePlatformId, module: LX.OnlineModuleKey) =>
    visibility?.[source]?.[module] !== false

  const toggleCell = (source: LX.OnlinePlatformId, module: LX.OnlineModuleKey) => {
    const next: LX.OnlinePlatformVisibility = {
      ...visibility,
      [source]: { ...(visibility?.[source] ?? {}), [module]: !isVisible(source, module) },
    }
    updateSetting({ 'online.platformVisibility': next })
  }

  const rows = useMemo(
    () =>
      ONLINE_PLATFORMS.map((source) => {
        const options = PLATFORM_MODULES[source].map(
          (module): MultiSelectOption => ({
            id: module,
            label: t(MODULE_LABEL[module]),
            checked: visibility?.[source]?.[module] !== false,
          })
        )
        const checked = options.filter((option) => option.checked)
        const summary =
          checked.length === 0
            ? t('setting_online_modules_none')
            : checked.length === options.length
              ? t('setting_online_modules_all')
              : checked.map((option) => option.label).join('、')
        return { source, options, summary }
      }),
    [visibility, t]
  )

  return (
    <View>
      {rows.map(({ source, options, summary }) => (
        <View
          key={source}
          style={[
            styles.row,
            {
              minHeight: s(44),
              paddingHorizontal: s(16),
              paddingVertical: s(8),
            },
          ]}
        >
          <Text style={styles.label}>{t(PLATFORM_LABEL[source])}</Text>
          <MultiSelect
            options={options}
            summary={summary}
            onToggle={(module) => toggleCell(source, module as LX.OnlineModuleKey)}
            minWidth={150}
          />
        </View>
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
