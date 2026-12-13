import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { toast } from '@/utils/tools'
import { playOnlineList } from '@/core/list'
import Card, { EmptyTip } from '../components/Card'
import Heatmap from '../components/Heatmap'
import DonutChart, { type DonutSegment } from '../components/DonutChart'
import {
  Bar,
  HAIR,
  KpiGrid,
  Latin,
  Mono,
  RankRow,
  fmtInt,
  type KpiItem,
} from '../components/AkBits'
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
  type TopItem,
} from '@/utils/playStatsAggregation'

type StatsItem = LX.Player.PlayStatsItem

const SOURCE_KEY_MAP: Record<string, string> = {
  kw: 'play_stats_source_kw',
  kg: 'play_stats_source_kg',
  tx: 'play_stats_source_tx',
  wy: 'play_stats_source_wy',
  mg: 'play_stats_source_mg',
  local: 'play_stats_source_local',
}

interface Props {
  list: StatsItem[]
  now: number
}

const FavoriteRow = memo(
  ({
    label,
    item,
    emptyText,
    countText,
    last,
  }: {
    label: string
    item?: TopItem
    emptyText: string
    countText: string
    last?: boolean
  }) => {
    const { ak, s } = useAk()
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: s(6),
          borderBottomWidth: last ? 0 : HAIR,
          borderBottomColor: ak.borderSubtle,
        }}
      >
        <Latin size={8} style={{ width: s(58) }}>
          {label}
        </Latin>
        <View style={{ flex: 1 }}>
          <Text size={12} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
            {item ? item.name : emptyText}
          </Text>
          {item?.extra ? (
            <Text size={9} color={ak.fgSubtle} numberOfLines={1} style={{ marginTop: s(2) }}>
              {item.extra}
            </Text>
          ) : null}
        </View>
        {item ? (
          <Mono size={10} weight="600" color={ak.accent}>
            {countText}
          </Mono>
        ) : null}
      </View>
    )
  }
)

export default memo(({ list, now }: Props) => {
  const { ak, s } = useAk()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [showAllRecent, setShowAllRecent] = useState(false)

  const units = useMemo(
    () => ({
      h: t('play_stats_unit_hour'),
      m: t('play_stats_unit_minute'),
      s: t('play_stats_unit_second'),
    }),
    [t]
  )

  const nowDate = useMemo(() => new Date(now), [now])
  const year = nowDate.getFullYear()
  const month = nowDate.getMonth()
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  const monthItems = useMemo(() => {
    const [start, end] = getMonthRange(year, month)
    return filterByRange(list, start, end)
  }, [list, year, month])

  const summary = useMemo(() => buildSummary(monthItems), [monthItems])
  const habits = useMemo(
    () => buildHabits(monthItems, year, month, now),
    [monthItems, year, month, now]
  )
  const favorites = useMemo(
    () => ({
      artist: buildTopArtists(monthItems, 'count', 1)[0],
      song: buildTopSongs(monthItems, 'count', 1)[0],
      album: buildTopAlbums(monthItems, 'count', 1)[0],
    }),
    [monthItems]
  )

  const topArtists = useMemo(() => buildTopArtists(monthItems, 'count', 5), [monthItems])
  const sources = useMemo(() => buildTopSources(list, 'time', 6), [list])
  const heatmap = useMemo(() => buildHeatmap(list, 52, now), [list, now])
  const recent = useMemo(
    () => getRecentPlays(list, showAllRecent ? 100 : 12),
    [list, showAllRecent]
  )
  const rankByTime = useMemo(() => buildTopSongs(list, 'time', 5), [list])
  const rankByCount = useMemo(() => buildTopSongs(list, 'count', 5), [list])

  const noData = t('play_stats_no_data')
  const weekLabels = useMemo(() => ['一', '二', '三', '四', '五', '六', '日'], [])

  const handlePlay = useCallback(
    (items: StatsItem[], index: number) => {
      const playable = items.filter((i) => i.musicInfo)
      if (!playable.length) {
        toast(t('play_stats_calendar_unplayable'))
        return
      }
      const seen = new Set<string>()
      const deduped: StatsItem[] = []
      for (const item of playable) {
        const mid = (item.musicInfo as LX.Music.MusicInfo | null)?.id
        if (!mid || seen.has(mid)) continue
        seen.add(mid)
        deduped.push(item)
      }
      const target = items[index]
      const targetMid = (target?.musicInfo as LX.Music.MusicInfo | null)?.id
      const targetIndex = Math.max(
        deduped.findIndex((i) => (i.musicInfo as LX.Music.MusicInfo | null)?.id === targetMid),
        0
      )
      void playOnlineList(
        'play_stats',
        deduped.map((i) => i.musicInfo) as LX.Music.MusicInfoOnline[],
        targetIndex
      )
    },
    [t]
  )

  const totalSourceSec = sources.reduce((sum, item) => sum + item.totalSec, 0)
  const kpis: KpiItem[] = [
    {
      label: 'TOTAL TIME',
      value: fmtInt(Math.floor(summary.totalSec / 3600)),
      unit: 'H',
      sub: `${Math.floor((summary.totalSec % 3600) / 60)} ${units.m}`,
    },
    {
      label: 'PLAYS',
      value: fmtInt(summary.playCount),
      unit: '×',
      sub: `${Math.round(summary.playCount / Math.max(summary.activeDays, 1))} / ${t('play_stats_monthly_active_days')}`,
    },
    {
      label: 'ACTIVE DAYS',
      value: String(summary.activeDays),
      unit: `/${daysInMonth}`,
      sub: `${Math.round(habits.activeRatio * 100)}%`,
    },
    {
      label: 'DISTINCT',
      value: fmtInt(summary.distinctSongs),
      unit: 'TRK',
      sub: t('play_stats_monthly_distinct'),
    },
  ]

  const artistTopSum = topArtists.reduce((sum, item) => sum + item.count, 0)
  const otherCount = Math.max(summary.playCount - artistTopSum, 0)
  const segments: DonutSegment[] = [
    ...topArtists.map((item) => ({ key: item.key, label: item.name, value: item.count })),
    ...(otherCount > 0 ? [{ key: '__other', label: 'OTHER', value: otherCount }] : []),
  ]

  const maxBucket = Math.max(...habits.bucketSecs, 1)

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: s(11), paddingBottom: bottomSafePadding + s(11) }}
    >
      <Card
        latin="MONTHLY SNAPSHOT"
        title={t('play_stats_monthly_title')}
        right={
          <Mono
            size={8}
            weight="600"
            color={ak.fgSubtle}
          >{`${year}.${String(month + 1).padStart(2, '0')}`}</Mono>
        }
        style={{ marginBottom: s(9) }}
        bodyStyle={{ padding: 0 }}
      >
        <View style={{ padding: s(8) }}>
          <KpiGrid items={kpis} cols={2} />
          <View
            style={{
              flexDirection: 'row',
              borderWidth: HAIR,
              borderTopWidth: 0,
              borderColor: ak.borderStrong,
            }}
          >
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'baseline',
                paddingHorizontal: s(8),
                paddingVertical: s(5),
                borderRightWidth: HAIR,
                borderRightColor: ak.borderSubtle,
              }}
            >
              <Latin size={8}>{'STREAK'}</Latin>
              <Mono size={14} weight="800" color={ak.accent} style={{ marginLeft: s(6) }}>
                {habits.longestStreak}
              </Mono>
              <Mono size={9} weight="600" color={ak.fgMuted} style={{ marginLeft: s(3) }}>
                {'D'}
              </Mono>
            </View>
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'baseline',
                paddingHorizontal: s(8),
                paddingVertical: s(5),
              }}
            >
              <Latin size={8}>{'DAILY AVG'}</Latin>
              <Mono size={14} weight="800" color={ak.accent} style={{ marginLeft: s(6) }}>
                {formatShortDuration(habits.activeAvgSec)}
              </Mono>
            </View>
          </View>
          <View style={{ flexDirection: 'row', marginTop: s(8) }}>
            {habits.bucketSecs.map((sec, index) => (
              <View key={index} style={{ flex: 1, alignItems: 'center' }}>
                <View style={{ height: s(30), width: s(14), justifyContent: 'flex-end' }}>
                  <View
                    style={{
                      width: '100%',
                      height: `${Math.max((sec / maxBucket) * 100, sec > 0 ? 8 : 2)}%`,
                      backgroundColor: index === habits.topBucket ? ak.accent : ak.accentMuted,
                    }}
                  />
                </View>
                <Mono size={7} weight="600" color={ak.fgSubtle} style={{ marginTop: s(3) }}>
                  {['00-06', '06-12', '12-18', '18-24'][index]}
                </Mono>
              </View>
            ))}
          </View>
        </View>
      </Card>

      <Card
        latin="ARTIST SHARE"
        title={t('play_stats_preference_title')}
        right={<Latin size={8}>{'BY PLAYS'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        {segments.length ? (
          <DonutChart
            segments={segments}
            centerTitle={fmtInt(summary.playCount)}
            centerSubtitle="PLAYS"
            formatValue={(seg) =>
              `${Math.round((seg.value / Math.max(summary.playCount, 1)) * 100)}%`
            }
          />
        ) : (
          <EmptyTip text={noData} />
        )}

        <View
          style={{
            flexDirection: 'row',
            marginTop: s(9),
            borderWidth: HAIR,
            borderColor: ak.borderStrong,
          }}
        >
          {sources.map((item, index) => {
            const pct = totalSourceSec > 0 ? (item.totalSec / totalSourceSec) * 100 : 0
            return (
              <View
                key={item.key}
                style={{
                  flex: 1,
                  paddingHorizontal: s(5),
                  paddingTop: s(5),
                  paddingBottom: s(6),
                  borderLeftWidth: index === 0 ? 0 : HAIR,
                  borderLeftColor: ak.borderSubtle,
                }}
              >
                <Latin size={8}>{item.name.toUpperCase()}</Latin>
                <Mono size={12} weight="800" color={ak.accent} style={{ marginTop: s(1) }}>
                  {String(Math.round(pct))}
                </Mono>
                <Bar pct={pct} height={2} style={{ marginTop: s(3), width: '100%' }} />
              </View>
            )
          })}
        </View>
      </Card>

      <Card
        latin="HEATMAP"
        title={t('play_stats_heatmap_title')}
        right={
          <Mono size={8} weight="600" color={ak.fgSubtle}>
            {`${fmtInt(Math.round(heatmap.totalSec / 3600))} H`}
          </Mono>
        }
        style={{ marginBottom: s(9) }}
      >
        <Heatmap
          weeks={heatmap.weeks}
          lessText={t('play_stats_heatmap_less')}
          moreText={t('play_stats_heatmap_more')}
          weekLabels={weekLabels}
        />
      </Card>

      <Card
        latin="TOP ARTISTS"
        title={t('play_stats_preference_artist')}
        right={<Latin size={8}>{'TOP 5'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        {topArtists.length ? (
          topArtists.map((item, index) => (
            <RankRow
              key={item.key}
              index={index}
              name={item.name}
              value={t('play_stats_play_times', { count: item.count })}
              pct={(item.count / Math.max(topArtists[0].count, 1)) * 100}
              last={index === topArtists.length - 1}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </Card>

      <Card latin="FAVORITES" title={t('play_stats_favorite_title')} style={{ marginBottom: s(9) }}>
        <FavoriteRow
          label={t('play_stats_favorite_artist')}
          item={favorites.artist}
          emptyText={noData}
          countText={t('play_stats_play_times', { count: favorites.artist?.count ?? 0 })}
        />
        <FavoriteRow
          label={t('play_stats_favorite_song')}
          item={favorites.song}
          emptyText={noData}
          countText={t('play_stats_play_times', { count: favorites.song?.count ?? 0 })}
        />
        <FavoriteRow
          label={t('play_stats_favorite_album')}
          item={favorites.album}
          emptyText={noData}
          countText={t('play_stats_play_times', { count: favorites.album?.count ?? 0 })}
          last
        />
      </Card>

      <Card
        latin="RECENT"
        title={t('play_stats_recent_title')}
        right={
          list.length > 12 ? (
            <Pressable
              onPress={() => {
                setShowAllRecent((v) => !v)
              }}
            >
              <Mono size={8} weight="600" color={ak.accent}>
                {t('play_stats_recent_more')}
              </Mono>
            </Pressable>
          ) : null
        }
        style={{ marginBottom: s(9) }}
      >
        {recent.length ? (
          recent.map((item, index) => (
            <RankRow
              key={item.id}
              index={index}
              name={item.name || t('play_stats_unknown_song')}
              meta={item.singer || t('play_stats_unknown_artist')}
              value={formatShortDuration(item.playTime)}
              pct={0}
              last={index === recent.length - 1}
              onPress={() => {
                handlePlay(recent, index)
              }}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </Card>

      <Card
        latin="RANK BY TIME"
        title={t('play_stats_rank_time_title')}
        style={{ marginBottom: s(9) }}
      >
        {rankByTime.length ? (
          rankByTime.map((item, index) => (
            <RankRow
              key={item.key}
              index={index}
              name={item.name}
              meta={item.extra}
              value={formatDuration(item.totalSec, units)}
              pct={(item.totalSec / Math.max(rankByTime[0].totalSec, 1)) * 100}
              last={index === rankByTime.length - 1}
              onPress={() => {
                handlePlay(
                  rankByTime.map((i) => i.sample),
                  index
                )
              }}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </Card>

      <Card latin="RANK BY COUNT" title={t('play_stats_rank_count_title')}>
        {rankByCount.length ? (
          rankByCount.map((item, index) => (
            <RankRow
              key={item.key}
              index={index}
              name={item.name}
              meta={item.extra}
              value={t('play_stats_play_times', { count: item.count })}
              pct={(item.count / Math.max(rankByCount[0].count, 1)) * 100}
              last={index === rankByCount.length - 1}
              onPress={() => {
                handlePlay(
                  rankByCount.map((i) => i.sample),
                  index
                )
              }}
            />
          ))
        ) : (
          <EmptyTip text={noData} />
        )}
      </Card>
    </ScrollView>
  )
})
