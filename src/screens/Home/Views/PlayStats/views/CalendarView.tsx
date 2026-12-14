import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { removePlayStatsItem } from '@/core/player/playStatsStore'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n } from '@/lang'
import {
  buildCalendarMonth,
  buildDayDetail,
  formatClock,
  formatDuration,
  getDayStart,
  type HeatmapDay,
} from '@/utils/playStatsAggregation'

import SectionCard, { EmptyTip } from '../components/Card'
import { HeatCell } from '../components/Heatmap'
import { QualityPill } from '../components/Pill'
import { playStatsRecords } from '../components/playRecords'
import { showToast } from '../components/toast'
import { STATS, WEEK_LABELS, useStatsTokens } from '../components/tokens'

type StatsItem = LX.Player.PlayStatsItem

interface Props {
  list: StatsItem[]
  now: number
}

const LIST_ID = 'play_stats_calendar'

export default memo(({ list, now }: Props) => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const confirmRef = useRef<ConfirmAlertType>(null)
  const pendingDeleteRef = useRef<string | null>(null)

  const [cursor, setCursor] = useState(() => {
    const d = new Date(now)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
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

  const todayStart = useMemo(() => getDayStart(now), [now])

  const calendar = useMemo(
    () => buildCalendarMonth(list, cursor.year, cursor.month),
    [list, cursor.year, cursor.month, deleteVersion]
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
    () => (selectedDay == null ? null : buildDayDetail(list, selectedDay)),
    [list, selectedDay, deleteVersion]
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
        <SectionCard
          title={t('play_stats_calendar_title')}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                accessibilityRole="button"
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
            right={
              hasItems ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8) }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('play_stats_calendar_play_all')}
                    onPress={() => {
                      handlePlay(dayItems, 0, false)
                    }}
                    style={({ pressed }) => [
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: s(6),
                        height: s(32),
                        paddingHorizontal: s(12),
                        borderRadius: s(8),
                        backgroundColor: c.accentSoft,
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Icon name="play-outline" rawSize={s(14)} color={c.accentFg} />
                    <Text size={13.5} color={c.accentFg} numberOfLines={1}>
                      {t('play_stats_calendar_play_all')}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('play_stats_calendar_play_random')}
                    onPress={() => {
                      handlePlay(dayItems, 0, true)
                    }}
                    style={({ pressed }) => [
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: s(6),
                        height: s(32),
                        paddingHorizontal: s(12),
                        borderRadius: s(8),
                        backgroundColor: c.track,
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Icon name="list-random" rawSize={s(14)} color={c.fg2} />
                    <Text size={13.5} color={c.fg2} numberOfLines={1}>
                      {t('play_stats_calendar_play_random')}
                    </Text>
                  </Pressable>
                </View>
              ) : null
            }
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
                      <QualityPill quality={item.quality} />
                      <Text size={11.5} color={c.fg3} numberOfLines={1} style={{ flexShrink: 0 }}>
                        {formatDuration(item.playTime, units)}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('play_stats_calendar_delete')}
                    onPress={() => {
                      handleDelete(item.id)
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
