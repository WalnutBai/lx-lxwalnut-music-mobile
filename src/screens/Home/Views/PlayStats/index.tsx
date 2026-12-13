import { memo, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { adjustColorOpacity } from '@/screens/PlayDetail/components/SettingPopup/cardColor'
import { usePlayStats, useNowTick } from './hooks'
import { HAIR, Latin, Mono, pad2 } from './components/AkBits'
import Overview from './views/Overview'
import CalendarView from './views/CalendarView'
import LibraryAnalysis from './views/LibraryAnalysis'
import ConfigView from './views/ConfigView'

type ActiveTab = 'overview' | 'calendar' | 'library' | 'config'

type TabKey =
  | 'play_stats_tab_overview'
  | 'play_stats_tab_calendar'
  | 'play_stats_tab_library'
  | 'play_stats_tab_config'

const TABS: { id: ActiveTab; num: string; key: TabKey; latin: string }[] = [
  { id: 'overview', num: '01', key: 'play_stats_tab_overview', latin: 'STATISTICS' },
  { id: 'calendar', num: '02', key: 'play_stats_tab_calendar', latin: 'CALENDAR' },
  { id: 'library', num: '03', key: 'play_stats_tab_library', latin: 'LIBRARY' },
  { id: 'config', num: '04', key: 'play_stats_tab_config', latin: 'CONFIG' },
]

export default memo(() => {
  const { ak: pal, s } = useAk()
  const t = useI18n()
  const { list, loading } = usePlayStats()
  const now = useNowTick()
  const [tab, setTab] = useState<ActiveTab>('overview')
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]
  const date = new Date(now)

  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: s(2), flexDirection: 'row' }}>
        <View style={{ flex: 38, backgroundColor: pal.accent }} />
        <View style={{ flex: 33, backgroundColor: adjustColorOpacity(pal.accent, 50) }} />
        <View style={{ flex: 29, backgroundColor: adjustColorOpacity(pal.accent, 22) }} />
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          paddingLeft: s(14),
          paddingRight: s(14),
          paddingTop: s(9),
          paddingBottom: s(8),
          borderBottomWidth: HAIR,
          borderBottomColor: pal.border,
        }}
      >
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: 0,
            height: 0,
            borderTopWidth: s(10),
            borderRightWidth: s(10),
            borderTopColor: pal.accent,
            borderRightColor: 'transparent',
          }}
        />
        <Mono size={24} weight="800" color={pal.accent} style={{ lineHeight: s(24) }}>
          {current.num}
        </Mono>
        <View style={{ flex: 1, marginLeft: s(9) }}>
          <Text
            size={16}
            color={pal.fg}
            numberOfLines={1}
            style={{ fontWeight: '800', letterSpacing: s(16) * 0.06 }}
          >
            {t(current.key)}
          </Text>
          <Latin size={8} style={{ marginTop: s(2) }}>
            {current.latin}
          </Latin>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Mono size={9} weight="700" color={pal.accent}>
            {date.getFullYear()}.{pad2(date.getMonth() + 1)}
          </Mono>
          <Latin size={8} style={{ marginTop: s(2) }}>
            {list.length} REC
          </Latin>
        </View>
      </View>

      <View
        style={{
          flexDirection: 'row',
          borderBottomWidth: HAIR,
          borderBottomColor: pal.border,
        }}
      >
        {TABS.map((item, index) => {
          const active = item.id === tab
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                setTab(item.id)
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={{
                flex: 1,
                paddingVertical: s(6),
                alignItems: 'center',
                backgroundColor: active ? pal.accent : 'transparent',
                borderLeftWidth: index === 0 ? 0 : HAIR,
                borderLeftColor: pal.border,
              }}
            >
              <Mono
                size={8}
                weight="700"
                color={active ? pal.accentFg : pal.fgSubtle}
                style={{ opacity: active ? 0.72 : 1 }}
              >
                {item.num}
              </Mono>
              <Text
                size={12}
                color={active ? pal.accentFg : pal.fgMuted}
                style={{ fontWeight: active ? '700' : '400', marginTop: s(2) }}
              >
                {t(item.key)}
              </Text>
            </Pressable>
          )
        })}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={pal.accent} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {tab === 'overview' ? <Overview list={list} now={now} /> : null}
          {tab === 'calendar' ? <CalendarView list={list} now={now} /> : null}
          {tab === 'library' ? <LibraryAnalysis /> : null}
          {tab === 'config' ? <ConfigView recordCount={list.length} /> : null}
        </View>
      )}
    </View>
  )
})
