import { memo, useEffect, useMemo } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import {
  loadLibraryFromCache,
  useLocalLibrary,
  fillMissingQualities,
} from '@/screens/Home/Views/LocalMusic/store'
import {
  buildLibraryAnalysis,
  formatDuration,
  formatSize,
  type LibraryAnalysis as Analysis,
} from '@/utils/playStatsAggregation'
import Card, { EmptyTip } from '../components/Card'
import DonutChart, { CHART_COLORS, type DonutSegment } from '../components/DonutChart'
import { QUALITY_COLORS } from '@/utils/qualityBadge'

const QUALITY_LABEL: Record<string, string> = {
  master: 'Master',
  atmos_plus: 'Atmos+',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'Flac',
  '320k': '320K',
  '128k': '128K',
}

const QUALITY_ORDER = ['master', 'atmos_plus', 'atmos', 'hires', 'flac', '320k', '128k']

const StatCell = memo(({ value, label }: { value: string; label: string }) => {
  const theme = useTheme()
  return (
    <View style={styles.cell}>
      <Text size={17} color={theme['c-primary-font']} style={styles.cellValue} numberOfLines={1}>
        {value}
      </Text>
      <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
})

export default memo(() => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const t = useI18n()
  const library = useLocalLibrary()

  useEffect(() => {
    void loadLibraryFromCache().then(() => {
      void fillMissingQualities()
    })
  }, [])

  const analysis = useMemo<Analysis | null>(() => {
    if (!library?.songs?.length) return null
    return buildLibraryAnalysis(
      library.songs.map((s) => ({ path: s.path, size: s.size, duration: s.duration }))
    )
  }, [library])

  const units = useMemo(
    () => ({
      h: t('play_stats_unit_hour'),
      m: t('play_stats_unit_minute'),
      s: t('play_stats_unit_second'),
    }),
    [t]
  )

  if (library === null) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme['c-primary-font']} />
      </View>
    )
  }

  if (!analysis) {
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}
      >
        <Card title={t('play_stats_library_title')}>
          <EmptyTip text={t('play_stats_library_empty')} />
        </Card>
      </ScrollView>
    )
  }

  const formatSegments: DonutSegment[] = analysis.formats.map((f, i) => ({
    key: f.key,
    label: f.label,
    value: f.count,
    color: CHART_COLORS[i % CHART_COLORS.length],
  }))
  const qualityMap = new Map<string, number>()
  for (const s of library?.songs ?? []) {
    const q = s.quality
    if (!q) continue
    qualityMap.set(q, (qualityMap.get(q) ?? 0) + 1)
  }
  const qualitySegments: DonutSegment[] = [...qualityMap.entries()]
    .sort((a, b) => {
      const ia = a[0] === 'unknown' ? QUALITY_ORDER.length : QUALITY_ORDER.indexOf(a[0])
      const ib = b[0] === 'unknown' ? QUALITY_ORDER.length : QUALITY_ORDER.indexOf(b[0])
      if (ia === -1 || ib === -1) return String(a[0]).localeCompare(String(b[0]))
      return ia - ib
    })
    .map(([q, count]) => ({
      key: q,
      label: QUALITY_LABEL[q] ?? (q === 'unknown' ? '未知' : q),
      value: count,
      color: QUALITY_COLORS[q] ?? '#94A3B8',
    }))

  const formatCount = (seg: DonutSegment) => t('play_stats_songs', { count: seg.value })

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}
    >
      <Card title={t('play_stats_library_title')}>
        <View style={styles.statRow}>
          <StatCell value={String(analysis.songCount)} label={t('play_stats_library_song_count')} />
          <StatCell
            value={formatSize(analysis.totalSize)}
            label={t('play_stats_library_total_size')}
          />
          <StatCell
            value={formatDuration(analysis.totalDuration, units)}
            label={t('play_stats_library_total_duration')}
          />
        </View>
      </Card>

      <Card title={t('play_stats_library_format')}>
        <DonutChart
          segments={formatSegments}
          centerTitle={String(analysis.songCount)}
          centerSubtitle={t('play_stats_library_song_count')}
          formatValue={formatCount}
        />
      </Card>

      <Card title={t('play_stats_library_quality')}>
        <DonutChart
          segments={qualitySegments}
          centerTitle={String(analysis.songCount)}
          centerSubtitle={t('play_stats_library_song_count')}
          formatValue={formatCount}
        />
      </Card>
    </ScrollView>
  )
})

const styles = createStyle({
  scroll: {
    flex: 1,
  },
  scrollContent: {},
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
  },
  cellValue: {
    fontWeight: '600',
    marginBottom: 4,
  },
})
