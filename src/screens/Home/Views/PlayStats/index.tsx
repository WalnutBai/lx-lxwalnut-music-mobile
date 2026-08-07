// 听歌统计入口：顶部标签栏（概览 / 日历 / 曲库 / 配置）
// 概览与日历为只读统计（读 playStatsStore），曲库分析读本地音乐曲库，配置做统计自定义设置
import { memo, useState } from 'react'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { usePlayStats, useNowTick } from './hooks'
import Overview from './views/Overview'
import CalendarView from './views/CalendarView'
import LibraryAnalysis from './views/LibraryAnalysis'
import ConfigView from './views/ConfigView'

type ActiveTab = 'overview' | 'calendar' | 'library' | 'config'

const TABS: { id: ActiveTab; key: string }[] = [
  { id: 'overview', key: 'play_stats_tab_overview' },
  { id: 'calendar', key: 'play_stats_tab_calendar' },
  { id: 'library', key: 'play_stats_tab_library' },
  { id: 'config', key: 'play_stats_tab_config' },
]

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const { list, loading } = usePlayStats()
  const now = useNowTick()
  const [tab, setTab] = useState<ActiveTab>('overview')

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {TABS.map((item) => (
          <TouchableOpacity key={item.id} style={styles.tab} onPress={() => setTab(item.id)}>
            <Text
              style={{
                ...styles.tabText,
                borderBottomColor: tab === item.id ? theme['c-primary-font-active'] : 'transparent',
              }}
              color={tab === item.id ? theme['c-primary-font'] : theme['c-font']}
            >
              {t(item.key)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={theme['c-primary-font']} />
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

const styles = createStyle({
  container: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
  },
  tabText: {
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
