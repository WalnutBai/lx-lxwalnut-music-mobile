import { memo, useCallback, useMemo, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { playOnlineList } from '@/core/list'
import Card, { EmptyTip } from '../components/Card'
import Heatmap from '../components/Heatmap'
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

const PERIOD_KEYS = [
  'play_stats_period_dawn',
  'play_stats_period_morning',
  'play_stats_period_afternoon',
  'play_stats_period_night',
] as const

const PERIOD_RANGES = ['00-06', '06-12', '12-18', '18-24']

const SOURCE_KEY_MAP: Record<string, string> = {
  kw: 'play_stats_source_kw',
  kg: 'play_stats_source_kg',
  tx: 'play_stats_source_tx',
  wy: 'play_stats_source_wy',
  mg: 'play_stats_source_mg',
  local: 'play_stats_source_local',
}

/** 数字 + 说明的格子 */
const StatCell = memo(({ value, label }: { value: string; label: string }) => {
  const theme = useTheme()
  return (
    <View style={styles.cell}>
      <Text size={19} color={theme['c-primary-font']} style={styles.cellValue} numberOfLines={1}>
        {value}
      </Text>
      <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
})

/** 「最爱 xx」一行 */
const FavoriteRow = memo(
  ({
    label,
    item,
    emptyText,
    countText,
  }: {
    label: string
    item?: TopItem
    emptyText: string
    countText: string
  }) => {
    const theme = useTheme()
    return (
      <View style={styles.favRow}>
        <Text size={13} color={theme['c-font-label']} style={styles.favLabel}>
          {label}
        </Text>
        <View style={styles.favBody}>
          <Text size={14} numberOfLines={1}>
            {item ? item.name : emptyText}
          </Text>
          {item?.extra ? (
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
              {item.extra}
            </Text>
          ) : null}
        </View>
        {item ? (
          <Text size={12} color={theme['c-primary-font']}>
            {countText}
          </Text>
        ) : null}
      </View>
    )
  }
)

/** 排行榜一行 */
const RankRow = memo(
  ({
    index,
    title,
    subtitle,
    value,
    onPress,
  }: {
    index: number
    title: string
    subtitle: string
    value: string
    onPress?: () => void
  }) => {
    const theme = useTheme()
    const top3 = index < 3
    return (
      <TouchableOpacity activeOpacity={onPress ? 0.6 : 1} onPress={onPress} style={styles.rankRow}>
        <Text
          size={13}
          color={top3 ? theme['c-primary-font'] : theme['c-font-label']}
          style={{ ...styles.rankIndex, fontWeight: top3 ? '700' : '400' }}
        >
          {index + 1}
        </Text>
        <View style={styles.rankBody}>
          <Text size={14} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <Text size={12} color={theme['c-font-label']}>
          {value}
        </Text>
      </TouchableOpacity>
    )
  }
)

/** 偏好画像里的一组横向标签 */
const PreferenceGroup = memo(
  ({ label, items, emptyText }: { label: string; items: TopItem[]; emptyText: string }) => {
    const theme = useTheme()
    return (
      <View style={styles.prefGroup}>
        <Text size={12} color={theme['c-font-label']} style={styles.prefLabel}>
          {label}
        </Text>
        {items.length ? (
          <View style={styles.tagWrap}>
            {items.map((i, index) => (
              <View
                key={i.key}
                style={{
                  ...styles.tag,
                  backgroundColor:
                    index === 0 ? theme['c-primary-alpha-800'] : theme['c-button-background'],
                }}
              >
                <Text
                  size={12}
                  numberOfLines={1}
                  color={index === 0 ? theme['c-primary-font'] : theme['c-font']}
                >
                  {i.name}
                </Text>
                <Text size={10} color={theme['c-font-label']} style={styles.tagValue}>
                  {formatShortDuration(i.totalSec)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text size={12} color={theme['c-font-label']}>
            {emptyText}
          </Text>
        )}
      </View>
    )
  }
)

interface Props {
  list: StatsItem[]
  now: number
}

export default memo(({ list, now }: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [showAllRecent, setShowAllRecent] = useState(false)
  const { width, height } = useWindowSize()
  const isLandscape = width > height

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

  const monthItems = useMemo(() => {
    const [start, end] = getMonthRange(year, month)
    return filterByRange(list, start, end)
  }, [list, year, month])

  const summary = useMemo(() => buildSummary(monthItems), [monthItems])
  const topArtist = useMemo(() => buildTopArtists(monthItems, 'count', 1)[0], [monthItems])
  const topSong = useMemo(() => buildTopSongs(monthItems, 'count', 1)[0], [monthItems])
  const topAlbum = useMemo(() => buildTopAlbums(monthItems, 'count', 1)[0], [monthItems])
  const habits = useMemo(
    () => buildHabits(monthItems, year, month, now),
    [monthItems, year, month, now]
  )

  const prefArtists = useMemo(() => buildTopArtists(list, 'time', 6), [list])
  const prefAlbums = useMemo(() => buildTopAlbums(list, 'time', 6), [list])
  const prefSources = useMemo(() => buildTopSources(list, 'time', 6), [list])

  const heatmap = useMemo(() => buildHeatmap(list, 8, now), [list, now])
  const recent = useMemo(
    () => getRecentPlays(list, showAllRecent ? 100 : 20),
    [list, showAllRecent]
  )
  // eslint-disable-next-line no-console
  console.log(
    '[PlayStats][recent]',
    'showAllRecent=', showAllRecent,
    'order=', JSON.stringify(recent.map((i, idx) => `${idx + 1}.${i.name}`)),
  )
  const rankByTime = useMemo(() => buildTopSongs(list, 'time', 10), [list])
  const rankByCount = useMemo(() => buildTopSongs(list, 'count', 10), [list])

  const noData = t('play_stats_no_data')
  const weekLabels = useMemo(() => ['一', '二', '三', '四', '五', '六', '日'], [])

  const handlePlay = useCallback(
    (items: StatsItem[], index: number) => {
      const playable = items.filter((i) => i.musicInfo)
      if (!playable.length) {
        toast(t('play_stats_calendar_unplayable'))
        return
      }
      // ⚠️ 必须先按 musicInfo.id 去重再交给播放器：listMusicOverwrite（listManage.ts:224）
      // 写入 TEMP 列表时会按 musicInfo.id 去重，而最近播放里同一首歌有多条统计记录
      //（musicInfo 相同、统计记录 id 不同）。若不去重，playList 用的下标是含重复的
      // 原始下标，索引到去重后的列表就错位/越界 —— 点 A 播 B、下标越界时点了没反应。
      const seen = new Set<string>()
      const deduped: StatsItem[] = []
      for (const item of playable) {
        const mid = (item.musicInfo as LX.Music.MusicInfo | null)?.id
        if (!mid || seen.has(mid)) continue
        seen.add(mid)
        deduped.push(item)
      }
      const target = items[index]
      // ⚠️ 必须按 musicInfo.id 定位：去重保留的是每首歌第一条记录，点击的行可能是
      // 同一首歌的后继重复记录（记录 id 不同、musicInfo 相同），按记录 id 找会 miss
      // 而回退到 0（永远播去重后第一条）。
      const targetMid = (target?.musicInfo as LX.Music.MusicInfo | null)?.id
      const targetIndex = Math.max(
        deduped.findIndex((i) => (i.musicInfo as LX.Music.MusicInfo | null)?.id === targetMid),
        0
      )
      // eslint-disable-next-line no-console
      console.log(
        '[PlayStats][handlePlay]',
        'clickedIndex=', index,
        'clicked=', JSON.stringify({ id: target?.id, name: target?.name, singer: target?.singer }),
        'playableIndex=', targetIndex,
        'playing=', JSON.stringify({
          id: deduped[targetIndex]?.id,
          name: deduped[targetIndex]?.name,
          singer: deduped[targetIndex]?.singer,
        }),
        'order=', JSON.stringify(deduped.map((i, idx) => `${idx + 1}.${i.name}`)),
      )
      void playOnlineList(
        'play_stats',
        deduped.map((i) => i.musicInfo) as LX.Music.MusicInfoOnline[],
        targetIndex
      )
    },
    [t]
  )

  const maxBucket = Math.max(...habits.bucketSecs, 1)

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}>
      <View style={isLandscape ? styles.grid : undefined}>
        {/* ① 本月听歌报告 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_monthly_title')}
        >
          <View style={styles.cellRow}>
            <StatCell
              value={formatDuration(summary.totalSec, units)}
              label={t('play_stats_monthly_total_time')}
            />
            <StatCell
              value={t('play_stats_play_times', { count: summary.playCount })}
              label={t('play_stats_monthly_play_count')}
            />
          </View>
          <View style={styles.cellRow}>
            <StatCell
              value={t('play_stats_days', { count: summary.activeDays })}
              label={t('play_stats_monthly_active_days')}
            />
            <StatCell
              value={t('play_stats_songs', { count: summary.distinctSongs })}
              label={t('play_stats_monthly_distinct')}
            />
          </View>
        </Card>

        {/* ② 这个月最常听 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_favorite_title')}
        >
          <FavoriteRow
            label={t('play_stats_favorite_artist')}
            item={topArtist}
            emptyText={noData}
            countText={t('play_stats_play_times', { count: topArtist?.count ?? 0 })}
          />
          <FavoriteRow
            label={t('play_stats_favorite_song')}
            item={topSong}
            emptyText={noData}
            countText={t('play_stats_play_times', { count: topSong?.count ?? 0 })}
          />
          <FavoriteRow
            label={t('play_stats_favorite_album')}
            item={topAlbum}
            emptyText={noData}
            countText={t('play_stats_play_times', { count: topAlbum?.count ?? 0 })}
          />
        </Card>

        {/* ③ 听歌习惯 */}
        <Card style={isLandscape ? styles.gridCard : undefined} title={t('play_stats_habit_title')}>
          <View style={styles.cellRow}>
            <StatCell
              value={habits.topBucket >= 0 ? t(PERIOD_KEYS[habits.topBucket]) : noData}
              label={t('play_stats_habit_period')}
            />
            <StatCell
              value={t('play_stats_days', { count: habits.longestStreak })}
              label={t('play_stats_habit_streak')}
            />
          </View>
          <View style={styles.cellRow}>
            <StatCell
              value={formatDuration(habits.activeAvgSec, units)}
              label={t('play_stats_habit_daily_avg')}
            />
            <StatCell
              value={`${Math.round(habits.activeRatio * 100)}%`}
              label={t('play_stats_habit_active_ratio')}
            />
          </View>
          <View style={styles.bucketRow}>
            {habits.bucketSecs.map((sec, index) => (
              <View key={index} style={styles.bucketItem}>
                <View style={styles.bucketBarBox}>
                  <View
                    style={{
                      ...styles.bucketBar,
                      height: `${Math.max((sec / maxBucket) * 100, sec > 0 ? 6 : 2)}%`,
                      backgroundColor:
                        index === habits.topBucket
                          ? theme['c-primary']
                          : theme['c-primary-alpha-600'],
                    }}
                  />
                </View>
                <Text size={10} color={theme['c-font-label']} style={styles.bucketLabel}>
                  {PERIOD_RANGES[index]}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        {/* ④ 长期偏好画像 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_preference_title')}
          desc={t('play_stats_preference_desc')}
        >
          <PreferenceGroup
            label={t('play_stats_preference_artist')}
            items={prefArtists}
            emptyText={noData}
          />
          <PreferenceGroup
            label={t('play_stats_preference_album')}
            items={prefAlbums}
            emptyText={noData}
          />
          <PreferenceGroup
            label={t('play_stats_preference_source')}
            items={prefSources.map((i) => ({
              ...i,
              name: SOURCE_KEY_MAP[i.name] ? t(SOURCE_KEY_MAP[i.name] as any) : i.name,
            }))}
            emptyText={noData}
          />
        </Card>

        {/* ⑤ 听歌热力图 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_heatmap_title')}
          desc={t('play_stats_heatmap_desc')}
        >
          <Heatmap
            weeks={heatmap.weeks}
            lessText={t('play_stats_heatmap_less')}
            moreText={t('play_stats_heatmap_more')}
            weekLabels={weekLabels}
          />
        </Card>

        {/* ⑥ 最近播放 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_recent_title')}
          right={
            list.length > 20 ? (
              <TouchableOpacity
                onPress={() => {
                  setShowAllRecent((v) => !v)
                }}
              >
                <Text size={12} color={theme['c-primary-font']}>
                  {t('play_stats_recent_more')}
                </Text>
              </TouchableOpacity>
            ) : null
          }
        >
          {recent.length ? (
            recent.map((item, index) => (
              <RankRow
                key={item.id}
                index={index}
                title={item.name || t('play_stats_unknown_song')}
                subtitle={item.singer || t('play_stats_unknown_artist')}
                value={formatShortDuration(item.playTime)}
                onPress={() => {
                  handlePlay(recent, index)
                }}
              />
            ))
          ) : (
            <EmptyTip text={noData} />
          )}
        </Card>

        {/* ⑦ 听歌时长排行 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_rank_time_title')}
        >
          {rankByTime.length ? (
            rankByTime.map((item, index) => (
              <RankRow
                key={item.key}
                index={index}
                title={item.name}
                subtitle={item.extra}
                value={formatDuration(item.totalSec, units)}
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

        {/* ⑧ 播放次数排行 */}
        <Card
          style={isLandscape ? styles.gridCard : undefined}
          title={t('play_stats_rank_count_title')}
        >
          {rankByCount.length ? (
            rankByCount.map((item, index) => (
              <RankRow
                key={item.key}
                index={index}
                title={item.name}
                subtitle={item.extra}
                value={t('play_stats_play_times', { count: item.count })}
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
      </View>
    </ScrollView>
  )
})

const styles = createStyle({
  scroll: {
    flex: 1,
  },
  scrollContent: {},
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  gridCard: {
    width: '48%',
    marginHorizontal: '1%',
  },
  cellRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  cell: {
    flex: 1,
    paddingRight: 8,
  },
  cellValue: {
    fontWeight: '600',
    marginBottom: 2,
  },
  favRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
  },
  favLabel: {
    width: 62,
  },
  favBody: {
    flex: 1,
    paddingRight: 8,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  rankIndex: {
    width: 24,
  },
  rankBody: {
    flex: 1,
    paddingRight: 8,
  },
  prefGroup: {
    marginTop: 10,
  },
  prefLabel: {
    marginBottom: 5,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginRight: 6,
    marginBottom: 6,
    maxWidth: '100%',
  },
  tagValue: {
    marginLeft: 5,
  },
  bucketRow: {
    flexDirection: 'row',
    marginTop: 14,
    height: 58,
  },
  bucketItem: {
    flex: 1,
    alignItems: 'center',
  },
  bucketBarBox: {
    flex: 1,
    width: 18,
    justifyContent: 'flex-end',
  },
  bucketBar: {
    width: '100%',
    borderRadius: 3,
  },
  bucketLabel: {
    marginTop: 4,
  },
})
