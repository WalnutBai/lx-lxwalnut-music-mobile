import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, View, type DimensionValue, type ViewStyle } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { toast } from '@/utils/tools'
import { playOnlineList } from '@/core/list'
import { removePlayStatsItem } from '@/core/player/playStatsStore'
import Card, { EmptyTip } from '../components/Card'
import { Chip, HAIR, Latin, Mono, pad2 } from '../components/AkBits'
import {
  buildCalendarMonth,
  buildDayDetail,
  buildHabits,
  filterByRange,
  formatClock,
  formatDuration,
  getMonthRange,
  type HeatmapDay,
} from '@/utils/playStatsAggregation'

type StatsItem = LX.Player.PlayStatsItem

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']
const PERIOD_RANGES = ['00-06', '06-12', '12-18', '18-24']

interface Props {
  list: StatsItem[]
  now: number
}

export default memo(({ list, now }: Props) => {
  const { ak, s } = useAk()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const confirmRef = useRef<ConfirmAlertType>(null)
  const pendingDeleteRef = useRef<string | null>(null)

  const nowDate = useMemo(() => new Date(now), [now])
  const [cursor, setCursor] = useState(() => ({
    year: nowDate.getFullYear(),
    month: nowDate.getMonth(),
  }))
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

  const habits = useMemo(() => {
    const [start, end] = getMonthRange(cursor.year, cursor.month)
    return buildHabits(filterByRange(list, start, end), cursor.year, cursor.month, now)
  }, [list, cursor.year, cursor.month, now])

  const selectedDay = useMemo(() => {
    if (selectedDayTs != null && calendar.cells.some((c) => c && c.ts === selectedDayTs))
      return selectedDayTs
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

  const playItems = useCallback(
    (items: StatsItem[], index: number, random: boolean) => {
      const playable = items.filter((i) => i.musicInfo)
      if (!playable.length) {
        toast(t('play_stats_calendar_unplayable'))
        return
      }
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
  const dayTitle =
    selectedDay != null
      ? t('play_stats_calendar_day_title', {
          month: new Date(selectedDay).getMonth() + 1,
          day: new Date(selectedDay).getDate(),
        })
      : t('play_stats_calendar_day_empty')

  const cellWidth = `${100 / 7}%` as DimensionValue
  const maxBucket = Math.max(...habits.bucketSecs, 1)

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: s(11), paddingBottom: bottomSafePadding + s(11) }}
      >
        <Card
          latin="CALENDAR"
          title={t('play_stats_calendar_title')}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                hitSlop={s(6)}
                onPress={() => {
                  changeMonth(-1)
                }}
                style={{
                  width: s(20),
                  height: s(18),
                  borderWidth: HAIR,
                  borderColor: ak.borderStrong,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Mono size={9} weight="700" color={ak.fgMuted}>
                  {'<'}
                </Mono>
              </Pressable>
              <Mono size={10} weight="700" color={ak.fg} style={{ marginHorizontal: s(6) }}>
                {monthTitle}
              </Mono>
              <Pressable
                hitSlop={s(6)}
                onPress={() => {
                  changeMonth(1)
                }}
                style={{
                  width: s(20),
                  height: s(18),
                  borderWidth: HAIR,
                  borderColor: ak.borderStrong,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Mono size={9} weight="700" color={ak.fgMuted}>
                  {'>'}
                </Mono>
              </Pressable>
            </View>
          }
          style={{ marginBottom: s(9) }}
        >
          <View style={{ flexDirection: 'row' }}>
            {WEEK_LABELS.map((label) => (
              <View key={label} style={{ width: cellWidth, alignItems: 'center' }}>
                <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
                  {label}
                </Text>
              </View>
            ))}
          </View>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              marginTop: s(4),
              borderWidth: HAIR,
              borderColor: ak.borderStrong,
            }}
          >
            {calendar.cells.map((cell, index) => {
              const col = index % 7
              const row = Math.floor(index / 7)
              const totalRows = Math.ceil(calendar.cells.length / 7)
              const selected = !!cell && cell.ts === selectedDay
              const base: ViewStyle = {
                width: cellWidth,
                height: s(34),
                paddingHorizontal: s(4),
                paddingTop: s(3),
                paddingBottom: s(3),
                justifyContent: 'space-between',
                borderRightWidth: col === 6 ? 0 : HAIR,
                borderBottomWidth: row === totalRows - 1 ? 0 : HAIR,
                borderColor: ak.borderSubtle,
                backgroundColor: selected ? ak.accentSubtle : 'transparent',
              }
              if (!cell) return <View key={`e${index}`} style={base} />
              const fill = calendar.maxSec > 0 ? (cell.sec / calendar.maxSec) * 100 : 0
              return (
                <Pressable
                  key={cell.ts}
                  onPress={() => {
                    setSelectedDayTs(cell.ts)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={base}
                >
                  <Mono
                    size={9}
                    weight={selected ? '800' : '600'}
                    color={selected ? ak.accent : cell.count > 0 ? ak.fgSecondary : ak.fgSubtle}
                  >
                    {pad2(new Date(cell.ts).getDate())}
                  </Mono>
                  <View style={{ width: '100%', height: s(2), backgroundColor: ak.borderSubtle }}>
                    <View
                      style={{
                        width: `${fill}%`,
                        height: '100%',
                        backgroundColor: ak.accent,
                        opacity: cell.future ? 0.4 : 1,
                      }}
                    />
                  </View>
                </Pressable>
              )
            })}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: s(7) }}>
            <Text size={9} color={ak.fgSubtle} numberOfLines={1} style={{ flex: 1 }}>
              {t('play_stats_calendar_summary', {
                days: calendar.activeDays,
                count: calendar.totalCount,
                time: formatDuration(calendar.totalSec, units),
              })}
            </Text>
          </View>
        </Card>

        <Card
          latin="DAILY LOG"
          title={dayTitle}
          right={
            dayDetail && dayDetail.count > 0 ? (
              <View style={{ flexDirection: 'row' }}>
                <Pressable
                  onPress={() => {
                    playItems(dayDetail.items, 0, false)
                  }}
                  style={{
                    borderWidth: HAIR,
                    borderColor: ak.accent,
                    paddingHorizontal: s(6),
                    paddingVertical: s(3),
                    marginRight: s(5),
                  }}
                >
                  <Mono size={8} weight="700" color={ak.accent}>
                    {t('play_stats_calendar_play_all')}
                  </Mono>
                </Pressable>
                <Pressable
                  onPress={() => {
                    playItems(dayDetail.items, 0, true)
                  }}
                  style={{
                    borderWidth: HAIR,
                    borderColor: ak.borderStrong,
                    paddingHorizontal: s(6),
                    paddingVertical: s(3),
                  }}
                >
                  <Mono size={8} weight="700" color={ak.fgMuted}>
                    {t('play_stats_calendar_play_random')}
                  </Mono>
                </Pressable>
              </View>
            ) : null
          }
          style={{ marginBottom: s(9) }}
          bodyStyle={{ paddingTop: 0, paddingBottom: 0 }}
        >
          {dayDetail && dayDetail.items.length ? (
            dayDetail.items.map((item, index) => (
              <View
                key={item.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: s(6),
                  borderTopWidth: index === 0 ? 0 : HAIR,
                  borderTopColor: ak.borderSubtle,
                }}
              >
                <Mono size={9} weight="600" color={ak.fgSubtle} style={{ width: s(34) }}>
                  {formatClock(item.playedAt)}
                </Mono>
                <Pressable
                  style={{ flex: 1 }}
                  onPress={() => {
                    playItems(dayDetail.items, index, false)
                  }}
                >
                  <Text size={12} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
                    {item.name || t('play_stats_unknown_song')}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(3) }}>
                    <Text
                      size={9}
                      color={ak.fgSubtle}
                      numberOfLines={1}
                      style={{ maxWidth: s(96) }}
                    >
                      {item.singer || t('play_stats_unknown_artist')}
                    </Text>
                    <View style={{ width: s(5) }} />
                    {item.source ? <Chip>{item.source.toUpperCase()}</Chip> : null}
                    <View style={{ width: s(4) }} />
                    {item.quality ? <Chip>{item.quality.toUpperCase()}</Chip> : null}
                  </View>
                </Pressable>
                <Mono size={10} weight="600" color={ak.fgMuted}>
                  {formatDuration(item.playTime, units)}
                </Mono>
                <Pressable
                  hitSlop={s(8)}
                  onPress={() => {
                    handleDelete(item.id)
                  }}
                  style={{ marginLeft: s(8) }}
                >
                  <Mono size={11} weight="600" color={ak.fgSubtle}>
                    {'×'}
                  </Mono>
                </Pressable>
              </View>
            ))
          ) : (
            <EmptyTip text={t('play_stats_calendar_day_empty')} />
          )}
        </Card>

        <Card latin="HOUR BUCKETS" title={t('play_stats_habit_period')}>
          <View style={{ flexDirection: 'row', borderWidth: HAIR, borderColor: ak.borderStrong }}>
            {habits.bucketSecs.map((sec, index) => {
              const hot = index === habits.topBucket
              return (
                <View
                  key={index}
                  style={{
                    flex: 1,
                    paddingHorizontal: s(6),
                    paddingTop: s(4),
                    paddingBottom: s(5),
                    borderLeftWidth: index === 0 ? 0 : HAIR,
                    borderLeftColor: ak.borderSubtle,
                  }}
                >
                  <Mono size={9} weight="700" color={hot ? ak.accent : ak.fgSubtle}>
                    {`${Math.round(
                      (sec /
                        Math.max(
                          habits.bucketSecs.reduce((a, b) => a + b, 0),
                          1
                        )) *
                        100
                    )}%`}
                  </Mono>
                  <View style={{ height: s(26), justifyContent: 'flex-end', marginTop: s(3) }}>
                    <View
                      style={{
                        width: '100%',
                        height: `${Math.max((sec / maxBucket) * 100, sec > 0 ? 8 : 2)}%`,
                        backgroundColor: hot ? ak.accent : ak.accentMuted,
                      }}
                    />
                  </View>
                  <Latin size={7} style={{ marginTop: s(3) }}>
                    {PERIOD_RANGES[index]}
                  </Latin>
                </View>
              )
            })}
          </View>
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
