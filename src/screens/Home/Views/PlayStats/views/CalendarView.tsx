import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Popup, { type PopupType } from '@/components/common/Popup'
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

const QUALITY_LABELS: Record<string, string> = {
  '128k': '128K',
  '320k': '320K',
  flac: 'FLAC',
  hires: 'Hi-Res',
  atmos: '臻品全景声',
  atmos_plus: '全景声 Plus',
  master: '母带',
}

interface Props {
  list: StatsItem[]
  now: number
}

export default memo(({ list, now }: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const popupRef = useRef<PopupType>(null)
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

  const dayDetail = useMemo(
    () => (selectedDayTs == null ? null : buildDayDetail(list, selectedDayTs)),
    // deleteVersion 用于删除后强制重算
    [list, selectedDayTs, deleteVersion]
  )

  const changeMonth = useCallback((offset: number) => {
    setCursor((c) => {
      const d = new Date(c.year, c.month + offset, 1)
      return { year: d.getFullYear(), month: d.getMonth() }
    })
  }, [])

  const handlePressDay = useCallback((day: HeatmapDay) => {
    setSelectedDayTs(day.ts)
    popupRef.current?.setVisible(true)
  }, [])

  const playItems = useCallback(
    (items: StatsItem[], index: number, random: boolean) => {
      const playable = items.filter((i) => i.musicInfo)
      if (!playable.length) {
        toast(t('play_stats_calendar_unplayable'))
        return
      }
      let queue = playable
      let targetIndex = index
      if (random) {
        queue = playable.slice().sort(() => Math.random() - 0.5)
        targetIndex = 0
      } else {
        const target = items[index]
        targetIndex = Math.max(
          playable.findIndex((i) => i.id === target?.id),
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

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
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
                  selected={!!cell && cell.ts === selectedDayTs}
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
      </ScrollView>

      <Popup ref={popupRef} title={t('play_stats_calendar_title')}>
        <View style={styles.popup}>
          {dayDetail ? (
            <>
              <View style={styles.popupHeader}>
                <Text size={15} style={styles.popupTitle}>
                  {t('play_stats_calendar_day_title', {
                    month: new Date(dayDetail.dateKey.replace(/-/g, '/')).getMonth() + 1,
                    day: new Date(dayDetail.dateKey.replace(/-/g, '/')).getDate(),
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']}>
                  {t('play_stats_calendar_summary', {
                    days: dayDetail.count > 0 ? 1 : 0,
                    count: dayDetail.count,
                    time: formatDuration(dayDetail.totalSec, units),
                  })}
                </Text>
              </View>

              {dayDetail.items.length ? (
                <>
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

                  <ScrollView style={styles.timeline}>
                    {dayDetail.items.map((item, index) => (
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
                              <View style={{ ...styles.qualityTag, borderColor: theme['c-primary'] }}>
                                <Text size={9} color={theme['c-primary-font']}>
                                  {QUALITY_LABELS[item.quality] ?? item.quality}
                                </Text>
                              </View>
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
                    ))}
                  </ScrollView>
                </>
              ) : (
                <EmptyTip text={t('play_stats_calendar_day_empty')} />
              )}
            </>
          ) : null}
        </View>
      </Popup>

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
  scrollContent: {
    paddingBottom: 20,
  },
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
  popup: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    maxHeight: 460,
  },
  popupHeader: {
    paddingVertical: 8,
  },
  popupTitle: {
    fontWeight: '600',
    marginBottom: 2,
  },
  actionRow: {
    flexDirection: 'row',
    paddingBottom: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    marginRight: 8,
  },
  actionText: {
    marginLeft: 5,
  },
  timeline: {
    maxHeight: 320,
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
  qualityTag: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 3,
    paddingVertical: 1,
    marginRight: 6,
  },
  tlDelete: {
    padding: 10,
  },
})
