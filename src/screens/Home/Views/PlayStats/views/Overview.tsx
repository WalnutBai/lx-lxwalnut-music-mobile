import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import Text from '@/components/common/Text'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n, type Message } from '@/lang'
import {
  buildHabits,
  buildHeatmap,
  buildSummary,
  buildTopAlbums,
  buildTopArtists,
  buildTopSongs,
  buildTopSources,
  filterByRange,
  formatDuration,
  formatShortDuration,
  getMonthRange,
  getRecentPlays,
  type HeatmapDay,
  type TopItem,
} from '@/utils/playStatsAggregation'

import { EmptyTip, SectionCard } from '../components/Card'
import { DataRow } from '../components/DataRow'
import DonutChart, { type DonutSegment } from '../components/DonutChart'
import { splitBigDuration } from '../components/format'
import Heatmap from '../components/Heatmap'
import { Kpi, KpiRow } from '../components/Kpi'
import MiniBars from '../components/MiniBars'
import { playStatsRecords } from '../components/playRecords'
import Segmented from '../components/Segmented'
import { showToast } from '../components/toast'
import {
  CHART_COLORS,
  SOURCE_COLORS,
  SOURCE_LABEL_KEY,
  WEEK_LABELS,
  useStatsTokens,
} from '../components/tokens'

type StatsItem = LX.Player.PlayStatsItem
type RankBy = 'time' | 'count'

const LIST_ID = 'play_stats'

const PERIOD_KEYS: (keyof Message)[] = [
  'play_stats_period_dawn',
  'play_stats_period_morning',
  'play_stats_period_afternoon',
  'play_stats_period_night',
]

const PERIOD_RANGES = ['00-06', '06-12', '12-18', '18-24']

const UNIT_KEYS = {
  hour: 'play_stats_unit_hour',
  minute: 'play_stats_unit_minute',
} as const

interface Props {
  list: StatsItem[]
  now: number
}

export default memo(({ list, now }: Props) => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()

  const [rankBy, setRankBy] = useState<RankBy>('time')
  const [showAllRecent, setShowAllRecent] = useState(false)

  const units = useMemo(
    () => ({
      h: t('play_stats_unit_hour'),
      m: t('play_stats_unit_minute'),
      s: t('play_stats_unit_second'),
    }),
    [t]
  )

  const sourceLabel = useCallback(
    (key: string) => {
      const labelKey = SOURCE_LABEL_KEY[key]
      return labelKey ? t(labelKey as keyof Message) : key
    },
    [t]
  )

  const nowDate = useMemo(() => new Date(now), [now])
  const year = nowDate.getFullYear()
  const month = nowDate.getMonth()

  const monthItems = useMemo(() => {
    const [start, end] = getMonthRange(year, month)
    return filterByRange(list, start, end)
  }, [list, year, month])

  const summary = useMemo(() => buildSummary(monthItems), [monthItems])
  const favoriteItems = useMemo<TopItem[]>(
    () => [
      buildTopArtists(monthItems, 'count', 1)[0],
      buildTopSongs(monthItems, 'count', 1)[0],
      buildTopAlbums(monthItems, 'count', 1)[0],
    ],
    [monthItems]
  )
  const habits = useMemo(() => buildHabits(monthItems, year, month, now), [monthItems, year, month, now])

  const topSources = useMemo(() => buildTopSources(monthItems, 'time', 7), [monthItems])
  const prefArtists = useMemo(() => buildTopArtists(list, 'time', 6), [list])
  const prefAlbums = useMemo(() => buildTopAlbums(list, 'time', 6), [list])
  const prefSources = useMemo(() => buildTopSources(list, 'time', 6), [list])

  const heatmap = useMemo(() => buildHeatmap(list, 8, now), [list, now])
  const recent = useMemo(() => getRecentPlays(list, showAllRecent ? 100 : 20), [list, showAllRecent])
  const rankList = useMemo(() => buildTopSongs(list, rankBy, 10), [list, rankBy])

  const big = useMemo(() => splitBigDuration(summary.totalSec), [summary.totalSec])

  const sourceSegments = useMemo<DonutSegment[]>(
    () =>
      topSources.map((item, index) => ({
        key: item.key,
        label: sourceLabel(item.name),
        value: item.totalSec,
        color: SOURCE_COLORS[item.name] ?? CHART_COLORS[index % CHART_COLORS.length],
      })),
    [topSources, sourceLabel]
  )

  const habitBars = useMemo(
    () => PERIOD_RANGES.map((label, index) => ({ label, value: habits.bucketSecs[index] ?? 0 })),
    [habits]
  )

  const rankToggle = useMemo<{ key: RankBy; label: string }[]>(
    () => [
      { key: 'time', label: t('list_sort_modal_by_time') },
      { key: 'count', label: t('play_stats_monthly_play_count') },
    ],
    [t]
  )

  const favoriteRows = useMemo(
    () => [
      { key: 'artist', label: t('play_stats_favorite_artist'), item: favoriteItems[0] },
      { key: 'song', label: t('play_stats_favorite_song'), item: favoriteItems[1] },
      { key: 'album', label: t('play_stats_favorite_album'), item: favoriteItems[2] },
    ],
    [favoriteItems, t]
  )

  const prefGroups = useMemo(
    () => [
      { key: 'artist', label: t('play_stats_preference_artist'), items: prefArtists },
      { key: 'album', label: t('play_stats_preference_album'), items: prefAlbums },
      {
        key: 'source',
        label: t('play_stats_preference_source'),
        items: prefSources.map((item) => ({ ...item, name: sourceLabel(item.name) })),
      },
    ],
    [prefArtists, prefAlbums, prefSources, sourceLabel, t]
  )

  const noData = t('play_stats_no_data')

  const handlePlay = useCallback(
    (items: StatsItem[], index: number, random = false) => {
      if (!playStatsRecords(items, index, LIST_ID, random)) {
        showToast(t('play_stats_calendar_unplayable'))
      }
    },
    [t]
  )

  const handleDayPress = useCallback(
    (day: HeatmapDay) => {
      const date = new Date(day.ts)
      showToast(
        `${t('play_stats_calendar_day_title', { month: date.getMonth() + 1, day: date.getDate() })} · ${t('play_stats_play_times', { count: day.count })} · ${formatDuration(day.sec, units)}`
      )
    },
    [t, units]
  )

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: s(12),
        paddingBottom: Math.max(bottomSafePadding, s(24)),
      }}
      showsVerticalScrollIndicator={false}
    >
      <SectionCard title={t('play_stats_monthly_title')}>
        <View style={{ marginTop: s(14) }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: s(6) }}>
            <Text size={52} color={c.fg} style={{ fontWeight: '700' }}>
              {big.num}
            </Text>
            <Text size={14} color={c.fg2} style={{ marginBottom: s(9) }}>
              {t(UNIT_KEYS[big.unit])}
            </Text>
          </View>
          <Text size={12.5} color={c.fg3} style={{ marginTop: s(7) }}>
            {t('play_stats_monthly_total_time')}
          </Text>
          <KpiRow>
            <Kpi
              value={t('play_stats_play_times', { count: summary.playCount })}
              label={t('play_stats_monthly_play_count')}
            />
            <Kpi
              value={t('play_stats_days', { count: summary.activeDays })}
              label={t('play_stats_monthly_active_days')}
            />
            <Kpi
              value={t('play_stats_songs', { count: summary.distinctSongs })}
              label={t('play_stats_monthly_distinct')}
            />
          </KpiRow>
        </View>
      </SectionCard>

      <SectionCard title={t('play_stats_preference_source')} desc={t('play_stats_preference_desc')}>
        <DonutChart
          segments={sourceSegments}
          centerTitle={formatShortDuration(summary.totalSec)}
          centerSubtitle={t('play_stats_monthly_total_time')}
          emptyText={noData}
          formatValue={(seg, pct) => (
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(6) }}>
              <Text
                size={12.5}
                color={c.fg2}
                numberOfLines={1}
                style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}
              >
                {formatShortDuration(seg.value)}
              </Text>
              <Text
                size={11.5}
                color={c.fg3}
                numberOfLines={1}
                style={{ minWidth: s(30), textAlign: 'right', fontVariant: ['tabular-nums'] }}
              >
                {pct}%
              </Text>
            </View>
          )}
        />
      </SectionCard>

      <SectionCard title={t('play_stats_heatmap_title')} desc={t('play_stats_heatmap_desc')}>
        <Heatmap
          weeks={heatmap.weeks}
          weekLabels={WEEK_LABELS}
          lessText={t('play_stats_heatmap_less')}
          moreText={t('play_stats_heatmap_more')}
          onPressDay={handleDayPress}
        />
      </SectionCard>

      <SectionCard title={t('play_stats_habit_title')}>
        <MiniBars items={habitBars} highlight={habits.topBucket} />
        <KpiRow>
          <Kpi
            value={habits.topBucket >= 0 ? t(PERIOD_KEYS[habits.topBucket]) : noData}
            label={t('play_stats_habit_period')}
            valueSize={16}
          />
          <Kpi
            value={t('play_stats_days', { count: habits.longestStreak })}
            label={t('play_stats_habit_streak')}
            valueSize={16}
          />
        </KpiRow>
        <KpiRow style={{ marginTop: s(12) }}>
          <Kpi
            value={formatDuration(habits.activeAvgSec, units)}
            label={t('play_stats_habit_daily_avg')}
            valueSize={16}
          />
          <Kpi
            value={`${Math.round(habits.activeRatio * 100)}%`}
            label={t('play_stats_habit_active_ratio')}
            valueSize={16}
          />
        </KpiRow>
      </SectionCard>

      <SectionCard title={t('play_stats_favorite_title')}>
        {favoriteRows.map((row) => (
          <DataRow
            key={row.key}
            label={row.label}
            title={row.item ? row.item.name : noData}
            subtitle={row.item?.extra || undefined}
            trailing={
              row.item ? (
                <Text
                  size={12.5}
                  color={c.accentFg}
                  numberOfLines={1}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {t('play_stats_play_times', { count: row.item.count })}
                </Text>
              ) : undefined
            }
            onPress={
              row.item
                ? () => {
                    handlePlay([row.item!.sample], 0)
                  }
                : undefined
            }
          />
        ))}
      </SectionCard>

      <SectionCard
        title={rankBy === 'time' ? t('play_stats_rank_time_title') : t('play_stats_rank_count_title')}
        right={<Segmented compact items={rankToggle} value={rankBy} onChange={setRankBy} tone="neutral" />}
      >
        {rankList.length ? (
          rankList.map((item, index) => (
            <DataRow
              key={item.key}
              index={index}
              title={item.name}
              subtitle={item.extra || undefined}
              trailing={
                <Text
                  size={12.5}
                  color={c.fg2}
                  numberOfLines={1}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {rankBy === 'time'
                    ? formatDuration(item.totalSec, units)
                    : t('play_stats_play_times', { count: item.count })}
                </Text>
              }
              onPress={() => {
                handlePlay(
                  rankList.map((i) => i.sample),
                  index
                )
              }}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </SectionCard>

      <SectionCard
        title={t('play_stats_recent_title')}
        right={
          !showAllRecent && list.length > 20 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setShowAllRecent(true)
              }}
              style={({ pressed }) => ({
                paddingVertical: s(8),
                paddingLeft: s(8),
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text size={12.5} color={c.accentFg} numberOfLines={1}>
                {t('play_stats_recent_more')}
              </Text>
            </Pressable>
          ) : undefined
        }
      >
        {recent.length ? (
          recent.map((item, index) => (
            <DataRow
              key={item.id}
              index={index}
              title={item.name || t('play_stats_unknown_song')}
              subtitle={item.singer || t('play_stats_unknown_artist')}
              trailing={
                <Text
                  size={12.5}
                  color={c.fg2}
                  numberOfLines={1}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {formatShortDuration(item.playTime)}
                </Text>
              }
              onPress={() => {
                handlePlay(recent, index)
              }}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </SectionCard>

      <SectionCard title={t('play_stats_preference_title')} desc={t('play_stats_preference_desc')}>
        {prefGroups.map((group) => (
          <View key={group.key} style={{ marginTop: s(14) }}>
            <Text size={12.5} color={c.fg3} numberOfLines={1} style={{ marginBottom: s(7) }}>
              {group.label}
            </Text>
            {group.items.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(6) }}>
                {group.items.map((item, index) => (
                  <View
                    key={item.key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: s(6),
                      maxWidth: '100%',
                      height: s(27),
                      paddingHorizontal: s(10),
                      borderRadius: s(13),
                      backgroundColor: index === 0 ? c.accentSoft : c.track,
                    }}
                  >
                    <Text
                      size={12.5}
                      color={index === 0 ? c.accentFg : c.fg2}
                      numberOfLines={1}
                      style={{ flexShrink: 1 }}
                    >
                      {item.name}
                    </Text>
                    <Text
                      size={11.5}
                      color={c.fg3}
                      numberOfLines={1}
                      style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
                    >
                      {formatShortDuration(item.totalSec)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text size={12.5} color={c.fg3} numberOfLines={1}>
                {noData}
              </Text>
            )}
          </View>
        ))}
      </SectionCard>
    </ScrollView>
  )
})
