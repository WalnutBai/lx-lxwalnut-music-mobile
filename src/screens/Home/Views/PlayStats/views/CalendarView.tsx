import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import { QUALITY_BADGE_TYPE, getQualityBadgeText } from '@/utils/qualityBadge'
import { Icon } from '@/components/common/Icon'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { playOnlineList } from '@/core/list'
import { removePlayStatsItem } from '@/core/player/playStatsStore'
import Card, { EmptyTip } from '../components/Card'
import { HeatCell } from '../components/Heatmap'
import {
  buildCalendarMonth,
  buildDayDetail,
  formatClock,
  formatDuration,
  type HeatmapDay,
} from '@/utils/playStatsAggregation'

type StatsItem = LX.Player.PlayStatsItem

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

interface Props {
  list: StatsItem[]
  now: number
}

export default memo(({ list, now }: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const confirmRef = useRef<ConfirmAlertType>(null)
  const pendingDeleteRef = useRef<string | null>(null)

  const nowDate = useMemo(() => new Date(now), [now])
  const [cursor, setCursor] = useState(() => ({ year: nowDate.getFullYear(), month: nowDate.getMonth() }))
  const [selectedDayTs, setSelectedDayTs] = useState<number | null>(null)
  const [deleteVersion, setDeleteVersion] = useState(0)

  const units = useMemo(
    () => ({
      h: t('play_stats_unit_hour'),
      m: t('play_stats_unit_minute'),
      s: t('play_stats_unit_second'),
    }),
    [t]
  )

  const calendar = useMemo(
    () => buildCalendarMonth(list, cursor.year, cursor.month),
    [list, cursor.year, cursor.month]
  )

  // 当月有效选中天：优先保留当月选中日，否则选中当月最后一个有记录的天
  const selectedDay = useMemo(() => {
    if (selectedDayTs != null && calendar.cells.some((c) => c && c.ts === selectedDayTs)) return selectedDayTs
    const activeCells = calendar.cells.filter((c): c is HeatmapDay => !!c && c.count > 0)
    if (activeCells.length) return activeCells[activeCells.length - 1].ts
    return null
  }, [calendar, selectedDayTs])

  const dayDetail = useMemo(
    () => (selectedDay == null ? null : buildDayDetail(list, selectedDay)),
    [list, selectedDay, deleteVersion]
  )

  const changeMonth = useCallback((offset: number) => {
    setCursor((c) => {
      const d = new Date(c.year, c.month + offset, 1)
      return { year: d.getFullYear(), month: d.getMonth() }
    })
  }, [])

  const handlePressDay = useCallback((day: HeatmapDay) => {
    setSelectedDayTs(day.ts)
  }, [])

  const playItems = useCallback(
    (items: StatsItem[], index: number, random: boolean) => {
      const playable = items.filter((i) => i.musicInfo)
      if (!playable.length) {
        toast(t('play_stats_calendar_unplayable'))
        return
      }
      // ⚠️ 与 Overview.handlePlay 相同：必须先按 musicInfo.id 去重（listMusicOverwrite
      // 写入 TEMP 时会去重），否则下标与实际列表错位 —— 点 A 播 B / 越界无反应。
      const seen = new Set<string>()
      const deduped: typeof playable = []
      for (const item of playable) {
        const mid = (item.musicInfo as LX.Music.MusicInfo | null)?.id
        if (!mid || seen.has(mid)) continue
        seen.add(mid)
        deduped.push(item)
      }
      let queue = deduped
      let targetIndex = index
      if (random) {
        queue = deduped.slice().sort(() => Math.random() - 0.5)
        targetIndex = 0
      } else {
        const target = items[index]
        // ⚠️ 与 Overview 相同：按 musicInfo.id 定位（去重保留首条记录，点击行可能是
        // 同歌的后继重复记录，按记录 id 找会 miss 回退 0）。
        const targetMid = (target?.musicInfo as LX.Music.MusicInfo | null)?.id
        targetIndex = Math.max(
          deduped.findIndex((i) => (i.musicInfo as LX.Music.MusicInfo | null)?.id === targetMid),
          0
        )
      }
      void playOnlineList(
        'play_stats_calendar',
        queue.map((i) => i.musicInfo) as LX.Music.MusicInfoOnline[],
        targetIndex
      )
    },
    [t]
  )

  const handleDelete = useCallback((id: string) => {
    pendingDeleteRef.current = id
    confirmRef.current?.setVisible(true)
  }, [])

  const confirmDelete = useCallback(() => {
    const id = pendingDeleteRef.current
    pendingDeleteRef.current = null
    if (!id) return
    removePlayStatsItem(id)
    setDeleteVersion((v) => v + 1)
  }, [])

  const monthTitle = t('play_stats_calendar_month', { year: cursor.year, month: cursor.month + 1 })

  const dayTitle = selectedDay != null
    ? t('play_stats_calendar_day_title', {
        month: new Date(selectedDay).getMonth() + 1,
        day: new Date(selectedDay).getDate(),
      })
    : ''

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}>
        <Card
          title={t('play_stats_calendar_title')}
          right={
            <View style={styles.monthNav}>
              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => {
                  changeMonth(-1)
                }}
              >
                <Icon name="chevron-left" size={14} color={theme['c-font-label']} />
              </TouchableOpacity>
              <Text size={13} style={styles.monthTitle}>
                {monthTitle}
              </Text>
              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => {
                  changeMonth(1)
                }}
              >
                <Icon name="chevron-right" size={14} color={theme['c-font-label']} />
              </TouchableOpacity>
            </View>
          }
        >
          <View style={styles.weekRow}>
            {WEEK_LABELS.map((w) => (
              <Text key={w} size={11} color={theme['c-font-label']} style={styles.weekText}>
                {w}
              </Text>
            ))}
          </View>
          <View style={styles.grid}>
            {calendar.cells.map((cell, index) => (
              <View key={cell ? cell.ts : `empty_${index}`} style={styles.gridCell}>
                <HeatCell
                  day={cell}
                  size={30}
                  showLabel
                  selected={!!cell && cell.ts === selectedDay}
                  onPress={handlePressDay}
                />
              </View>
            ))}
          </View>
          <Text size={12} color={theme['c-font-label']} style={styles.summary}>
            {t('play_stats_calendar_summary', {
              days: calendar.activeDays,
              count: calendar.totalCount,
              time: formatDuration(calendar.totalSec, units),
            })}
          </Text>
        </Card>

        {/* 联动面板：跟随日历所选日期展示当天所有歌曲 */}
        <Card
          title={dayTitle || t('play_stats_calendar_day_empty')}
          right={
            dayDetail && dayDetail.count > 0 ? (
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={{ ...styles.actionBtn, backgroundColor: theme['c-primary-alpha-800'] }}
                  onPress={() => {
                    playItems(dayDetail.items, 0, false)
                  }}
                >
                  <Icon name="play-outline" size={13} color={theme['c-primary-font']} />
                  <Text size={13} color={theme['c-primary-font']} style={styles.actionText}>
                    {t('play_stats_calendar_play_all')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ ...styles.actionBtn, backgroundColor: theme['c-button-background'] }}
                  onPress={() => {
                    playItems(dayDetail.items, 0, true)
                  }}
                >
                  <Icon name="list-random" size={13} color={theme['c-font']} />
                  <Text size={13} style={styles.actionText}>
                    {t('play_stats_calendar_play_random')}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.summaryText}>
                <Text size={12} color={theme['c-font-label']}>
                  {dayDetail
                    ? t('play_stats_calendar_summary', {
                        days: dayDetail.count > 0 ? 1 : 0,
                        count: dayDetail.count,
                        time: formatDuration(dayDetail.totalSec, units),
                      })
                    : ''}
                </Text>
              </View>
            )
          }
        >
          {dayDetail && dayDetail.items.length ? (
            dayDetail.items.map((item, index) => (
              <View key={item.id} style={styles.tlRow}>
                <View style={styles.tlLeft}>
                  <Text size={12} color={theme['c-font-label']}>
                    {formatClock(item.playedAt)}
                  </Text>
                  <View style={{ ...styles.tlDot, backgroundColor: theme['c-primary'] }} />
                  <View
                    style={{
                      ...styles.tlLine,
                      backgroundColor:
                        index === dayDetail.items.length - 1 ? 'transparent' : theme['c-border-background'],
                    }}
                  />
                </View>
                <TouchableOpacity
                  style={styles.tlBody}
                  activeOpacity={0.6}
                  onPress={() => {
                    playItems(dayDetail.items, index, false)
                  }}
                >
                  <Text size={14} numberOfLines={1}>
                    {item.name || t('play_stats_unknown_song')}
                  </Text>
                  <View style={styles.tlMeta}>
                    <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={styles.tlSinger}>
                      {item.singer || t('play_stats_unknown_artist')}
                    </Text>
                    {item.quality ? (
                      <Badge type={QUALITY_BADGE_TYPE[item.quality] ?? 'grey'}>
                        {getQualityBadgeText(item.quality, t)}
                      </Badge>
                    ) : null}
                    <Text size={11} color={theme['c-font-label']}>
                      {formatDuration(item.playTime, units)}
                    </Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.tlDelete}
                  onPress={() => {
                    handleDelete(item.id)
                  }}
                >
                  <Icon name="remove" size={14} color={theme['c-font-label']} />
                </TouchableOpacity>
              </View>
            ))
          ) : (
            <EmptyTip text={t('play_stats_calendar_day_empty')} />
          )}
        </Card>
      </ScrollView>

      <ConfirmAlert
        ref={confirmRef}
        bgHide={false}
        title={t('play_stats_calendar_delete')}
        text={t('play_stats_calendar_delete_tip')}
        onConfirm={confirmDelete}
      />
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {},
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  navBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  monthTitle: {
    minWidth: 92,
    textAlign: 'center',
  },
  weekRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  weekText: {
    flex: 1,
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
  },
  gridCell: {
    width: `${100 / 7}%`,
    alignItems: 'center',
  },
  summary: {
    marginTop: 10,
    textAlign: 'center',
  },
  summaryText: {
    alignItems: 'flex-end',
  },
  actionRow: {
    flexDirection: 'row',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginLeft: 6,
  },
  actionText: {
    marginLeft: 4,
  },
  tlRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  tlLeft: {
    width: 52,
    alignItems: 'center',
    paddingTop: 8,
  },
  tlDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 4,
  },
  tlLine: {
    width: 1,
    flex: 1,
    minHeight: 20,
    marginTop: 2,
  },
  tlBody: {
    flex: 1,
    paddingVertical: 8,
    paddingRight: 6,
  },
  tlMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  tlSinger: {
    maxWidth: 120,
    marginRight: 6,
  },
  tlDelete: {
    padding: 10,
  },
})