import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { PLAYBACK_SOURCE_COLORS, PLAYBACK_SOURCE_LABELS } from '@/config/constant'
import { removePlayStatsItem, retentionStart } from '@/core/player/playStatsStore'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n } from '@/lang'
import {
  buildCalendarMonth,
  buildDayDetail,
  formatClock,
  formatDuration,
  getDayStart,
  getMonthRange,
  type HeatmapDay,
} from '@/utils/playStatsAggregation'

import { useStatsQuery } from '../hooks'
import { createMonthProjection } from '@/core/player/playStatsQuery'
import { statsMonth, playStatsMonthRevision } from '@/core/player/playStatsStore'
import SectionCard, { EmptyTip } from '../components/Card'
import { HeatCell } from '../components/Heatmap'
import { playStatsRecords } from '../components/playRecords'
import { showToast } from '../components/toast'
import { STATS, WEEK_LABELS, useStatsTokens } from '../components/tokens'

type StatsItem = LX.Player.PlayStatsItem

interface Props {
  now: number
}

const LIST_ID = 'play_stats_calendar'

export default memo(({ now }: Props) => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const confirmRef = useRef<ConfirmAlertType>(null)
  const pendingDeleteRef = useRef<{ item: StatsItem; month: string } | null>(null)

  const [cursor, setCursor] = useState(() => {
    const d = new Date(now)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const [selectedDayTs, setSelectedDayTs] = useState<number | null>(null)
  const month = statsMonth(new Date(cursor.year, cursor.month, 1).getTime())
  // Calendar keeps only the visible month, including its day details.
  const projectMonth = useMemo(() => createMonthProjection(items => items), [month])
  const query = useCallback(() => projectMonth(month), [projectMonth, month])
  const monthRevision = useCallback(() => playStatsMonthRevision(month), [month])
  const result = useStatsQuery(query, monthRevision)
  const list = result?.value ?? []
  const prevDisabled = new Date(cursor.year, cursor.month, 1).getTime() <= retentionStart(now)
  const nextDisabled = new Date(cursor.year, cursor.month + 1, 1).getTime() > now

  const units = useMemo(
    () => ({
      h: t('play_stats_unit_hour'),
      m: t('play_stats_unit_minute'),
      s: t('play_stats_unit_second'),
    }),
    [t]
  )

  const todayStart = useMemo(() => getDayStart(now), [now])

  const calendar = useMemo(
    () => buildCalendarMonth(list, cursor.year, cursor.month, true),
    [list, cursor.year, cursor.month]
  )

  // keep the selected day only while it still belongs to the visible month
  const selectedDay = useMemo(() => {
    if (selectedDayTs != null && calendar.cells.some((cell) => cell?.ts === selectedDayTs)) {
      return selectedDayTs
    }
    const activeCells = calendar.cells.filter((cell): cell is HeatmapDay => !!cell && cell.count > 0)
    if (activeCells.length) return activeCells[activeCells.length - 1].ts
    return null
  }, [calendar, selectedDayTs])

  const dayDetail = useMemo(
    () => (selectedDay == null ? null : buildDayDetail(list, selectedDay, getMonthRange(cursor.year, cursor.month))),
    [list, selectedDay, cursor.year, cursor.month]
  )

  const changeMonth = useCallback((offset: number) => {
    setCursor((prev) => {
      const d = new Date(prev.year, prev.month + offset, 1)
      return { year: d.getFullYear(), month: d.getMonth() }
    })
  }, [])

  const handlePressDay = useCallback((day: HeatmapDay) => {
    setSelectedDayTs(day.ts)
  }, [])

  const handlePlay = useCallback(
    (items: StatsItem[], index: number, random: boolean) => {
      if (!playStatsRecords(items, index, LIST_ID, random)) {
        showToast(t('play_stats_calendar_unplayable'))
      }
    },
    [t]
  )

  const handleDelete = useCallback((item: StatsItem) => {
    pendingDeleteRef.current = { item, month }
    confirmRef.current?.setVisible(true)
  }, [month])

  const confirmDelete = useCallback(() => {
    const pending = pendingDeleteRef.current
    pendingDeleteRef.current = null
    if (!pending) return
    void removePlayStatsItem(pending.item.id, pending.item.playedAt, pending.month).catch(() => showToast(t('play_stats_read_failed')))
  }, [t])

  const monthTitle = t('play_stats_calendar_month', {
    year: cursor.year,
    month: cursor.month + 1,
  })

  const selectedDate = selectedDay == null ? null : new Date(selectedDay)
  const dayTitle = selectedDate
    ? t('play_stats_calendar_day_title', {
        month: selectedDate.getMonth() + 1,
        day: selectedDate.getDate(),
      })
    : ''
  const dayItems = dayDetail?.items ?? []
  const hasItems = dayItems.length > 0

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: s(STATS.screenPad),
          paddingBottom: Math.max(bottomSafePadding, s(24)),
        }}
        showsVerticalScrollIndicator={false}
      >
        {!result ? <ActivityIndicator color={c.accent} /> : null}
        {result?.error ? <Text color={c.fg3}>{t('play_stats_read_failed')}</Text> : null}
        <SectionCard
          title={t('play_stats_calendar_title')}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                accessibilityRole="button"
                disabled={prevDisabled}
                onPress={() => {
                  changeMonth(-1)
                }}
                style={({ pressed }) => [
                  {
                    width: s(28),
                    height: s(28),
                    borderRadius: s(8),
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  pressed && { backgroundColor: c.press },
                  prevDisabled && { opacity: 0.35 },
                ]}
              >
                <Icon name="chevron-left" rawSize={s(14)} color={c.fg2} />
              </Pressable>
              <Text
                size={13.5}
                color={c.fg}
                numberOfLines={1}
                style={{ minWidth: s(96), textAlign: 'center', fontVariant: ['tabular-nums'] }}
              >
                {monthTitle}
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={nextDisabled}
                onPress={() => {
                  changeMonth(1)
                }}
                style={({ pressed }) => [
                  {
                    width: s(28),
                    height: s(28),
                    borderRadius: s(8),
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  pressed && { backgroundColor: c.press },
                  nextDisabled && { opacity: 0.35 },
                ]}
              >
                <Icon name="chevron-right" rawSize={s(14)} color={c.fg2} />
              </Pressable>
            </View>
          }
        >
          <View style={{ flexDirection: 'row', marginTop: s(12) }}>
            {WEEK_LABELS.map((label) => (
              <View key={label} style={{ width: `${100 / 7}%`, alignItems: 'center' }}>
                <Text size={11.5} color={c.fg3} numberOfLines={1}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: s(6) }}>
            {calendar.cells.map((cell, index) => (
              <View
                key={cell ? cell.ts : `blank_${index}`}
                style={{ width: `${100 / 7}%`, alignItems: 'center', marginVertical: s(4) }}
              >
                <HeatCell
                  day={cell}
                  size={38}
                  showLabel
                  selected={!!cell && cell.ts === selectedDay}
                  today={!!cell && cell.ts === todayStart}
                  onPress={handlePressDay}
                />
              </View>
            ))}
          </View>
          <Text size={12.5} color={c.fg3} style={{ marginTop: s(12), textAlign: 'center' }}>
            {t('play_stats_calendar_summary', {
              days: calendar.activeDays,
              count: calendar.totalCount,
              time: formatDuration(calendar.totalSec, units),
            })}
          </Text>
        </SectionCard>

        {selectedDay != null ? (
          <SectionCard
            title={dayTitle}
          >
            {hasItems ? (
              dayItems.map((item, index) => (
                <View key={item.id} style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                  <View style={{ width: s(52), flexShrink: 0, alignItems: 'center', paddingTop: s(9) }}>
                    <Text
                      size={12.5}
                      color={c.fg3}
                      numberOfLines={1}
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {formatClock(item.playedAt)}
                    </Text>
                    <View
                      style={{
                        width: s(6),
                        height: s(6),
                        borderRadius: s(3),
                        marginTop: s(5),
                        backgroundColor: c.accent,
                      }}
                    />
                    <View
                      style={{
                        width: s(1),
                        flex: 1,
                        minHeight: s(22),
                        marginTop: s(3),
                        backgroundColor: index === dayItems.length - 1 ? 'transparent' : c.hair,
                      }}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.name || t('play_stats_unknown_song')}
                    onPress={() => {
                      handlePlay(dayItems, index, false)
                    }}
                    style={({ pressed }) => ({
                      flexGrow: 1,
                      flexShrink: 1,
                      flexBasis: 0,
                      minWidth: 0,
                      paddingVertical: s(8),
                      paddingRight: s(6),
                      borderRadius: s(8),
                      backgroundColor: pressed ? c.press : 'transparent',
                    })}
                  >
                    <Text size={14.5} color={c.fg} numberOfLines={1}>
                      {item.name || t('play_stats_unknown_song')}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: s(6),
                        marginTop: s(3),
                        minWidth: 0,
                      }}
                    >
                      <Text
                        size={11.5}
                        color={c.fg3}
                        numberOfLines={1}
                        style={{ maxWidth: s(118), flexShrink: 1 }}
                      >
                        {item.singer || t('play_stats_unknown_artist')}
                      </Text>
                      {item.source ? (
                        <Text
                          size={9}
                          color={PLAYBACK_SOURCE_COLORS[item.source] ?? c.fg3}
                          numberOfLines={1}
                          style={{ marginRight: 5, fontWeight: '400', alignSelf: 'center' }}
                        >
                          {PLAYBACK_SOURCE_LABELS[item.source] ?? item.source.toUpperCase()}
                        </Text>
                      ) : null}
                      <Text size={11.5} color={c.fg3} numberOfLines={1} style={{ flexShrink: 0 }}>
                        {formatDuration(item.playTime, units)}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('play_stats_calendar_delete')}
                    onPress={() => {
                      handleDelete(item)
                    }}
                    style={({ pressed }) => [
                      {
                        width: s(36),
                        height: s(36),
                        flexShrink: 0,
                        marginTop: s(6),
                        borderRadius: s(8),
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                      pressed && { backgroundColor: c.press },
                    ]}
                  >
                    <Icon name="remove" rawSize={s(STATS.icon)} color={c.fg3} />
                  </Pressable>
                </View>
              ))
            ) : (
              <EmptyTip text={t('play_stats_calendar_day_empty')} />
            )}
          </SectionCard>
        ) : null}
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
