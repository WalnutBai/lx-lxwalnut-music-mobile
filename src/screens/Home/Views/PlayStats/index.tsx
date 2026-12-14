import { memo, useState } from 'react'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { useI18n, type Message } from '@/lang'
import { usePlayStats, useNowTick } from './hooks'
import { useStatsTokens } from './components/tokens'
import Overview from './views/Overview'
import CalendarView from './views/CalendarView'
import LibraryAnalysis from './views/LibraryAnalysis'
import ConfigView from './views/ConfigView'

type ActiveTab = 'overview' | 'calendar' | 'library' | 'config'

const TABS: { id: ActiveTab; key: keyof Message }[] = [
  { id: 'overview', key: 'play_stats_tab_overview' },
  { id: 'calendar', key: 'play_stats_tab_calendar' },
  { id: 'library', key: 'play_stats_tab_library' },
  { id: 'config', key: 'play_stats_tab_config' },
]

export default memo(() => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  const { list, loading } = usePlayStats()
  const now = useNowTick()
  const [tab, setTab] = useState<ActiveTab>('overview')

  return (
    <View style={{ flex: 1 }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          height: s(44),
          paddingHorizontal: s(12),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: c.hair,
        }}
      >
        {TABS.map((item) => {
          const active = tab === item.id
          return (
            <TouchableOpacity
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: s(9) }}
              onPress={() => setTab(item.id)}
            >
              <Text
                size={13.5}
                color={active ? c.fg : c.fg3}
                numberOfLines={1}
                style={{ fontWeight: active ? '600' : '400' }}
              >
                {t(item.key)}
              </Text>
              {active ? (
                <View
                  style={{
                    position: 'absolute',
                    left: '50%',
                    marginLeft: -s(11),
                    bottom: 0,
                    width: s(22),
                    height: s(2),
                    borderRadius: s(2),
                    backgroundColor: c.accent,
                  }}
                />
              ) : null}
            </TouchableOpacity>
          )
        })}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={c.accent} />
        </View>
      ) : (
        <>
          {tab === 'overview' ? <Overview list={list} now={now} /> : null}
          {tab === 'calendar' ? <CalendarView list={list} now={now} /> : null}
          {tab === 'library' ? <LibraryAnalysis /> : null}
          {tab === 'config' ? <ConfigView /> : null}
        </>
      )}
    </View>
  )
})
