import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { usePlayMusicInfo } from '@/store/player/hook'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
import {
  bumpDailySalt,
  generateRadioSongs,
  getDailySongs,
  isDisliked,
  isFavorite,
  toggleDislike,
  toggleFavorite,
} from '@/core/localRec'
import { skipCurrentIfDisliked } from '@/core/localRec/autoSkip'
import {
  useLocalDislikes,
  useLocalFavorites,
  useLocalRecPrefs,
  usePlayStatsTick,
} from '@/core/localRec/hooks'
import { statsMonthsInRange, retentionStart, statsMonth } from '@/core/player/playStatsStore'
import { createMonthProjection } from '@/core/player/playStatsQuery'
import { playSongs } from '../utils'
import RecPrefsPanel from '../components/RecPrefsPanel'
import type { LocalSong } from '../types'

interface StatsView {
  durationSec: number
  plays: number
  songs: number
  artists: number
  days: number
  topArtists: Array<{ name: string; n: number }>
  topSongs: Array<{ key: string; name: string; singer: string; n: number }>
}

const FIXED_ORDER = ['lyric', 'dailyRadio', 'quick', 'stats', 'prefs'] as const

const LYRIC_BOX_HEIGHT = 196
const LYRIC_LINE_COUNT = 5

const Card = ({ children, style }: { children: React.ReactNode; style?: any }) => {
  const surface = useSurface()
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: surface.elevated, borderColor: surface.border },
        style,
      ]}
    >
      {children}
    </View>
  )
}

const CardTitle = ({ icon, title }: { icon: string; title: string }) => {
  const theme = useTheme()
  return (
    <View style={styles.cardTitleRow}>
      <Icon name={icon} size={15} color={theme['c-primary']} />
      <Text size={14} color={theme['c-font']} style={styles.cardTitleText}>
        {title}
      </Text>
    </View>
  )
}

const MiniBtn = ({
  label,
  primary = false,
  active = false,
  onPress,
}: {
  label: string
  primary?: boolean
  active?: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const surface = useSurface()
  const bg = primary
    ? theme['c-primary']
    : active
      ? theme['c-primary-background-hover']
      : surface.surface
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      style={[
        styles.miniBtn,
        { backgroundColor: bg, borderColor: primary ? theme['c-primary'] : surface.border },
      ]}
    >
      <Text size={11} color={primary ? '#fff' : theme['c-font']} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

const FlexBtn = ({
  label,
  primary = false,
  active = false,
  onPress,
}: {
  label: string
  primary?: boolean
  active?: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const surface = useSurface()
  const bg = primary
    ? theme['c-primary']
    : active
      ? theme['c-primary-background-hover']
      : surface.surface
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      style={[
        styles.flexBtn,
        { backgroundColor: bg, borderColor: primary ? theme['c-primary'] : surface.border },
      ]}
    >
      <Text size={11} color={primary ? '#fff' : theme['c-font']} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

const formatDuration = (sec: number) => {
  if (!sec) return '0 分钟'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  if (h > 0) return `${h} 小时 ${m} 分`
  return `${Math.max(1, m)} 分钟`
}

const STATS_RANGES = ['today', '7d', '30d', '1y', 'all'] as const
type StatsRange = (typeof STATS_RANGES)[number]

const RANGE_LABELS: Record<StatsRange, string> = {
  today: '今天',
  '7d': '近 7 天',
  '30d': '近 30 天',
  '1y': '近 1 年',
  all: '全部',
}

const rangeStartTime = (range: StatsRange): number => {
  const now = new Date()
  switch (range) {
    case 'today': {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      return start.getTime()
    }
    case '7d':
      return now.getTime() - 7 * 24 * 3600 * 1000
    case '30d':
      return now.getTime() - 30 * 24 * 3600 * 1000
    case '1y':
      return now.getTime() - 365 * 24 * 3600 * 1000
    default:
      return 0
  }
}

type StatsRow = Pick<LX.Player.PlayStatsItem, 'id' | 'fingerprint' | 'musicId' | 'playedAt' | 'playTime' | 'name' | 'singer'>

const summarizeRows = (items: StatsRow[]) => {
  const songPlays = new Map<string, { n: number; name: string; singer: string }>()
  const artistPlays = new Map<string, number>()
  const daySet = new Set<string>()
  let durationSec = 0
  for (const item of items) {
    durationSec += item.playTime ?? 0
    const id = item.fingerprint || item.musicId || item.id
    if (item.singer) for (const artist of item.singer.split(/[\/、,&，;；|]+/)) {
      const name = artist.trim()
      if (name) artistPlays.set(name, (artistPlays.get(name) ?? 0) + 1)
    }
    const stat = songPlays.get(id)
    if (stat) stat.n++
    else songPlays.set(id, { n: 1, name: item.name ?? '', singer: item.singer ?? '' })
    if (item.playedAt) {
      const d = new Date(item.playedAt)
      daySet.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)
    }
  }
  return { songPlays, artistPlays, daySet, durationSec, plays: items.length }
}

const createStatsView = () => {
  // Cache derived counts for whole months. Only the moving range boundary needs compact time rows.
  const whole = createMonthProjection(summarizeRows)
  const boundary = createMonthProjection(items => items.map(({ id, fingerprint, musicId, playedAt, playTime, name, singer }): StatsRow =>
    ({ id, fingerprint, musicId, playedAt, playTime, name, singer })))
  return async (range: StatsRange): Promise<StatsView> => {
    const from = Math.max(rangeStartTime(range), retentionStart())
    const songPlays = new Map<string, { n: number; name: string; singer: string }>()
    const artistPlays = new Map<string, number>()
    const daySet = new Set<string>()
    let durationSec = 0
    let plays = 0
    for (const month of statsMonthsInRange(from, Infinity)) {
      const partial = month === statsMonth(from) &&
        from !== new Date(new Date(from).getFullYear(), new Date(from).getMonth(), 1).getTime()
      const data = partial ? summarizeRows((await boundary(month)).filter(item => item.playedAt >= from)) : await whole(month)
      durationSec += data.durationSec
      plays += data.plays
      for (const day of data.daySet) daySet.add(day)
      for (const [key, count] of data.artistPlays) artistPlays.set(key, (artistPlays.get(key) ?? 0) + count)
      for (const [key, item] of data.songPlays) {
        const previous = songPlays.get(key)
        if (previous) previous.n += item.n
        else songPlays.set(key, { ...item })
      }
    }
    return {
      durationSec,
      plays,
      songs: songPlays.size,
      artists: artistPlays.size,
      days: daySet.size,
      topArtists: [...artistPlays].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, n]) => ({ name, n })),
      topSongs: [...songPlays].filter(([, v]) => v.name).sort((a, b) => b[1].n - a[1].n).slice(0, 10)
        .map(([key, v]) => ({ key, name: v.name, singer: v.singer, n: v.n })),
    }
  }
}

export default memo(({ songs }: { songs: LocalSong[] }) => {
  const t = useI18n()
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const prefs = useLocalRecPrefs()
  const favorites = useLocalFavorites()
  const dislikes = useLocalDislikes()
  const statsTick = usePlayStatsTick()
  const dailyDate = new Date().toDateString()
  const statsOpen = useSettingValue('localRec.statsOpen')
  const statsRangeSetting = useSettingValue('localRec.statsRange')
  const statsRange: StatsRange = (STATS_RANGES as readonly string[]).includes(statsRangeSetting)
    ? (statsRangeSetting as StatsRange)
    : 'all'

  const playMusicInfo = usePlayMusicInfo()
  const lrcLines = useLrcSet()
  const lrcPlay = useLrcPlay()

  const [daily, setDaily] = useState<LocalSong[]>([])
  const buildStatsView = useMemo(createStatsView, [statsOpen, statsRange])
  const [statsView, setStatsView] = useState<StatsView | null>(null)
  const [prefsVisible, setPrefsVisible] = useState(false)

  const currentMusicInfo =
    playMusicInfo.musicInfo && 'progress' in playMusicInfo.musicInfo
      ? playMusicInfo.musicInfo.metadata.musicInfo
      : playMusicInfo.musicInfo
  const musicInfo = currentMusicInfo?.source === 'local' ? currentMusicInfo : null

  useEffect(() => {
    let cancelled = false
    if (!songs.length) {
      setDaily([])
      return
    }
    void getDailySongs(songs, { count: prefs.dailyN })
      .then((list) => {
        if (!cancelled) setDaily(list as LocalSong[])
      })
      .catch((err: any) => {
        console.log('[LocalRec] daily_failed', err?.message ?? err)
        if (!cancelled) setDaily([])
      })
    return () => {
      cancelled = true
    }
  }, [songs, prefs.dailyN, favorites.length, dislikes.length, dailyDate])

  useEffect(() => {
    if (!statsOpen) return
    let cancelled = false
    void buildStatsView(statsRange)
      .then((v) => {
        if (!cancelled) setStatsView(v)
      })
      .catch(() => {
        if (!cancelled) setStatsView(null)
      })
    return () => {
      cancelled = true
    }
  }, [statsOpen, statsTick, statsRange, buildStatsView])

  const favoriteSongs = useMemo(() => {
    const favSet = new Set(favorites)
    return songs.filter((song) => favSet.has(song.id))
  }, [songs, favorites])

  const openFavoritesPlaylist = useCallback(() => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (!componentId) return
    void navigations.pushLocalFavoritesScreen(componentId)
  }, [])

  const lyricWindow = useMemo(() => {
    if (!musicInfo || !lrcLines.length) return [] as Array<{ index: number; text: string }>
    const active = Math.max(0, lrcPlay.line)
    const half = Math.floor(LYRIC_LINE_COUNT / 2)
    const start = Math.max(0, active - half)
    const end = Math.min(lrcLines.length, active + half + 1)
    const list: Array<{ index: number; text: string }> = []
    for (let i = start; i < end; i++) {
      const text = lrcLines[i]?.text?.trim()
      if (!text) continue
      list.push({ index: i, text })
    }
    return list.slice(0, LYRIC_LINE_COUNT + 1)
  }, [musicInfo, lrcLines, lrcPlay.line])

  const lyricStyle = useMemo(() => ({ base: 16, active: 24, pad: 4 }), [])

  const lyricSlide = useSharedValue(0)
  const lyricAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lyricSlide.value * 30 }],
  }))
  const lyricLineRef = useRef(lrcPlay.line)
  useEffect(() => {
    const prev = lyricLineRef.current
    lyricLineRef.current = lrcPlay.line
    if (lrcPlay.line < 0 || Math.abs(lrcPlay.line - prev) > 2) return
    lyricSlide.value = 1
    lyricSlide.value = withTiming(0, { duration: 300 })
  }, [lrcPlay.line, lyricSlide])

  const playDaily = useCallback(async () => {
    if (!daily.length) {
      toast(t('local_home_empty_daily'), 'long')
      return
    }
    await playSongs(daily, 0)
  }, [daily, t])

  const refreshDaily = useCallback(async () => {
    if (!songs.length) {
      toast(t('local_home_empty_daily'), 'long')
      return
    }
    try {
      await bumpDailySalt()
      const list = await getDailySongs(songs, { force: true, count: prefs.dailyN })
      setDaily(list as LocalSong[])
      toast(t('local_home_daily_refreshed'))
    } catch (err: any) {
      console.log('[LocalRec] refresh_failed', err?.message ?? err)
      toast(`刷新失败：${err?.message ?? '未知错误'}`, 'long')
    }
  }, [songs, prefs.dailyN, t])

  const startRadio = useCallback(async () => {
    if (!songs.length) {
      toast(t('local_home_empty_daily'), 'long')
      return
    }
    try {
      const pool = await generateRadioSongs(songs, prefs.radioN)
      if (!pool.length) {
        toast(t('local_home_empty_daily'), 'long')
        return
      }
      toast(t('local_home_radio_started'))
      await playSongs(pool as LocalSong[], 0)
    } catch (err: any) {
      console.log('[LocalRec] radio_failed', err?.message ?? err)
      toast(`随机播放失败：${err?.message ?? '未知错误'}`, 'long')
    }
  }, [songs, prefs.radioN, t])

  const handleFavorite = useCallback(() => {
    if (!musicInfo) {
      toast(t('local_home_need_playing'), 'long')
      return
    }
    const added = toggleFavorite(musicInfo.id)
    toast(t(added ? 'local_home_fav_added' : 'local_home_fav_removed'))
  }, [musicInfo, t])

  const handleDislike = useCallback(() => {
    if (!musicInfo) {
      toast(t('local_home_need_playing'), 'long')
      return
    }
    const added = toggleDislike(musicInfo.id)
    toast(t(added ? 'local_home_dislike_added' : 'local_home_dislike_removed'))
    if (added) skipCurrentIfDisliked(musicInfo.id)
  }, [musicInfo, t])

  const toggleStats = useCallback(() => {
    updateSetting({ 'localRec.statsOpen': !statsOpen })
  }, [statsOpen])

  const openPlayDetail = useCallback(() => {
    if (!musicInfo) {
      toast(t('local_home_need_playing'), 'long')
      return
    }
    const ids = commonState.componentIds
    const componentId = ids[ids.length - 1]?.id
    if (componentId) navigations.pushPlayDetailScreen(componentId)
  }, [musicInfo, t])

  const renderModule = (id: string) => {
    switch (id) {
      case 'dailyRadio':
        return (
          <View style={styles.topRow}>
            <Card style={styles.halfCard}>
              <View style={styles.cardHead}>
                <CardTitle icon="love-filled" title={t('local_home_daily_title')} />
                <TouchableOpacity
                  onPress={() => setPrefsVisible(true)}
                  activeOpacity={0.7}
                  style={styles.headLink}
                >
                  <Text size={11} color={theme['c-font-label']}>
                    {t('local_home_adjust')}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text size={11} color={theme['c-font-label']} style={styles.cardSub}>
                {`${daily.length} ${t('local_home_unit_song')}`}
              </Text>
              <View style={styles.btnRow}>
                <FlexBtn
                  primary
                  label={t('local_home_play_all')}
                  onPress={() => void playDaily()}
                />
                <View style={{ width: 8 }} />
                <FlexBtn label={t('local_home_refresh')} onPress={() => void refreshDaily()} />
              </View>
            </Card>

            <Card style={styles.halfCard}>
              <View style={styles.cardHead}>
                <CardTitle icon="list-random" title={t('local_home_radio_title')} />
              </View>
              <Text
                size={11}
                color={theme['c-font-label']}
                style={styles.cardSub}
                numberOfLines={1}
              >
                {prefs.radioN} {t('local_home_unit_song')} · {t('local_home_radio_short')}
              </Text>
              <View style={styles.btnRow}>
                <FlexBtn
                  primary
                  label={t('local_home_radio_start')}
                  onPress={() => void startRadio()}
                />
              </View>
            </Card>
          </View>
        )
      case 'lyric':
        return (
          <TouchableOpacity activeOpacity={0.85} onPress={openPlayDetail}>
            <Card>
              <View style={styles.cardHead}>
                <CardTitle icon="music_time" title={t('local_main_lyric_title')} />
                <Text
                  size={11}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                  style={styles.nowPlaying}
                >
                  {musicInfo
                    ? `${musicInfo.name}${musicInfo.singer ? ` · ${musicInfo.singer}` : ''}`
                    : t('local_main_no_playing')}
                </Text>
              </View>
              {lyricWindow.length ? (
                <View style={[styles.lyricBox, { height: LYRIC_BOX_HEIGHT }]}>
                  <Animated.View style={lyricAnimatedStyle}>
                    {lyricWindow.map((item) => {
                      const active = item.index === lrcPlay.line
                      return (
                        <Text
                          key={`${item.index}-${item.text.slice(0, 6)}`}
                          size={active ? lyricStyle.active : lyricStyle.base}
                          color={active ? theme['c-primary'] : theme['c-font-label']}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          style={[
                            { marginVertical: lyricStyle.pad },
                            active ? styles.lyricLineActive : null,
                          ]}
                        >
                          {item.text}
                        </Text>
                      )
                    })}
                  </Animated.View>
                </View>
              ) : (
                <View style={[styles.lyricEmptyBox, { height: LYRIC_BOX_HEIGHT }]}>
                  <Text size={12} color={theme['c-font-label']}>
                    {musicInfo ? t('local_main_lyric_empty') : t('local_main_no_playing')}
                  </Text>
                </View>
              )}
              {musicInfo ? (
                <View style={styles.lyricHint}>
                  <Text size={10} color={theme['c-font-label']}>
                    {t('local_layout_lyric_hint')}
                  </Text>
                </View>
              ) : null}
            </Card>
          </TouchableOpacity>
        )
      case 'quick':
        return (
          <Card>
            <View style={styles.quickRow}>
              <FlexBtn
                label={`${t('local_home_fav_title')} ${favoriteSongs.length}`}
                onPress={openFavoritesPlaylist}
              />
              <View style={{ width: 8 }} />
              <FlexBtn
                label={
                  musicInfo && isFavorite(musicInfo.id)
                    ? t('local_home_liked')
                    : t('local_home_like')
                }
                active={!!musicInfo && isFavorite(musicInfo.id)}
                onPress={handleFavorite}
              />
              <View style={{ width: 8 }} />
              <FlexBtn
                label={
                  musicInfo && isDisliked(musicInfo.id)
                    ? t('local_home_disliked')
                    : t('local_home_dislike')
                }
                active={!!musicInfo && isDisliked(musicInfo.id)}
                onPress={handleDislike}
              />
            </View>
          </Card>
        )
      case 'stats':
        return (
          <Card>
            <TouchableOpacity activeOpacity={0.75} onPress={toggleStats} style={styles.statsHead}>
              <CardTitle icon="leaderboard" title={t('local_home_stats_title')} />
              <View style={styles.statsToggle}>
                <Text size={11} color={theme['c-font-label']}>
                  {statsOpen ? t('local_home_stats_collapse') : t('local_home_stats_expand')}
                </Text>
                <Text size={11} color={theme['c-font-label']} style={styles.statsArrow}>
                  {statsOpen ? '▴' : '▾'}
                </Text>
              </View>
            </TouchableOpacity>
            {statsOpen ? (
              <View style={styles.statsBody}>
                <View style={styles.rangeRow}>
                  {STATS_RANGES.map((key) => {
                    const active = statsRange === key
                    return (
                      <TouchableOpacity
                        key={key}
                        activeOpacity={0.75}
                        onPress={() => {
                          if (active) return
                          updateSetting({ 'localRec.statsRange': key })
                        }}
                        style={[
                          styles.rangeChip,
                          {
                            backgroundColor: active
                              ? theme['c-primary']
                              : theme['c-primary-alpha-900'],
                          },
                        ]}
                      >
                        <Text
                          size={11}
                          color={active ? '#fff' : theme['c-font-label']}
                          numberOfLines={1}
                        >
                          {RANGE_LABELS[key]}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
                {statsView && statsView.plays > 0 ? (
                  <>
                    <View style={styles.metricsRow}>
                      {[
                        {
                          label: t('local_home_stats_duration'),
                          value: formatDuration(statsView.durationSec),
                        },
                        { label: t('local_home_stats_plays'), value: `${statsView.plays}` },
                      ].map((m) => (
                        <View key={m.label} style={styles.metric}>
                          <Text size={16} color={theme['c-primary']} style={styles.metricValue}>
                            {m.value}
                          </Text>
                          <Text size={10} color={theme['c-font-label']}>
                            {m.label}
                          </Text>
                        </View>
                      ))}
                    </View>
                    <View style={styles.metricsRow}>
                      {[
                        { label: t('local_home_stats_songs'), value: `${statsView.songs}` },
                        { label: t('local_home_stats_artists'), value: `${statsView.artists}` },
                        { label: t('local_home_stats_days'), value: `${statsView.days}` },
                      ].map((m) => (
                        <View key={m.label} style={styles.metric}>
                          <Text size={15} color={theme['c-font']} style={styles.metricValue}>
                            {m.value}
                          </Text>
                          <Text size={10} color={theme['c-font-label']}>
                            {m.label}
                          </Text>
                        </View>
                      ))}
                    </View>
                    {statsView.topArtists.length ? (
                      <View style={styles.rankBlock}>
                        <Text size={12} color={theme['c-font']} style={styles.rankTitle}>
                          {t('local_home_stats_top_artist')}
                        </Text>
                        {statsView.topArtists.map((a, i) => (
                          <View key={a.name} style={styles.rankRow}>
                            <Text size={11} color={theme['c-font-label']} style={styles.rankIndex}>
                              {i + 1}
                            </Text>
                            <Text
                              size={12}
                              color={theme['c-font']}
                              numberOfLines={1}
                              style={styles.rankName}
                            >
                              {a.name}
                            </Text>
                            <Text size={11} color={theme['c-font-label']}>
                              {a.n} 次
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {statsView.topSongs.length ? (
                      <View style={styles.rankBlock}>
                        <Text size={12} color={theme['c-font']} style={styles.rankTitle}>
                          {t('local_home_stats_top_song')}
                        </Text>
                        {statsView.topSongs.map((s, i) => (
                          <View key={s.key} style={styles.rankRow}>
                            <Text size={11} color={theme['c-font-label']} style={styles.rankIndex}>
                              {i + 1}
                            </Text>
                            <Text
                              size={12}
                              color={theme['c-font']}
                              numberOfLines={1}
                              style={styles.rankName}
                            >
                              {s.name}
                              {s.singer ? ` · ${s.singer}` : ''}
                            </Text>
                            <Text size={11} color={theme['c-font-label']}>
                              {s.n} 次
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Text size={12} color={theme['c-font-label']} style={styles.emptyTip}>
                    {t('local_home_stats_empty')}
                  </Text>
                )}
              </View>
            ) : null}
          </Card>
        )
      case 'prefs':
        return (
          <Card>
            <View style={styles.cardHead}>
              <CardTitle icon="setting" title={t('local_home_prefs_title')} />
              <MiniBtn label={t('local_home_adjust')} onPress={() => setPrefsVisible(true)} />
            </View>
            <Text size={11} color={theme['c-font-label']} style={styles.cardSub}>
              {prefs.strength.toFixed(1)}× · {t('local_home_prefs_daily')} {prefs.dailyN} ·{' '}
              {t('local_home_prefs_radio')} {prefs.radioN} · {t('local_home_prefs_fav')}
              {prefs.preferFav ? t('local_home_on') : t('local_home_off')}
            </Text>
          </Card>
        )
      default:
        return null
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding + 16 }]}
      >
        {FIXED_ORDER.map((id) => (
          <View key={id} style={styles.moduleWrap}>
            {renderModule(id)}
          </View>
        ))}
      </ScrollView>

      {prefsVisible ? <RecPrefsPanel onClose={() => setPrefsVisible(false)} /> : null}
    </View>
  )
})

const styles = StyleSheet.create({
  scrollContent: {
    padding: 12,
  },
  moduleWrap: {
    marginBottom: 0,
  },
  flexBtn: {
    flex: 1,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  topRow: {
    flexDirection: 'row',
    gap: 10,
  },
  halfCard: {
    flex: 1,
    marginBottom: 10,
    paddingHorizontal: 12,
  },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginBottom: 10,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  cardTitleText: {
    marginLeft: 6,
    fontWeight: '600',
  },
  cardSub: {
    marginTop: 6,
  },
  headLink: {
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  emptyTip: {
    marginTop: 8,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  miniBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    marginRight: 8,
    marginTop: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nowPlaying: {
    flexShrink: 1,
    marginLeft: 10,
    textAlign: 'right',
  },
  lyricBox: {
    marginTop: 12,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  lyricEmptyBox: {
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lyricHint: {
    marginTop: 8,
    alignItems: 'flex-end',
  },
  lyricLineActive: {
    fontWeight: '700',
  },
  statsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statsArrow: {
    marginLeft: 4,
  },
  statsBody: {
    marginTop: 10,
  },
  rangeRow: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  rangeChip: {
    flex: 1,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
    paddingHorizontal: 4,
  },
  metricsRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  metric: {
    flex: 1,
  },
  metricValue: {
    fontWeight: '700',
  },
  rankBlock: {
    marginTop: 8,
  },
  rankTitle: {
    fontWeight: '600',
    marginBottom: 2,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
  },
  rankIndex: {
    width: 16,
  },
  rankName: {
    flex: 1,
    marginRight: 8,
  },
})
