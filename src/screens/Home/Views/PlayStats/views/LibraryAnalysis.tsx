import { memo, useEffect, useMemo } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'

import Text from '@/components/common/Text'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n } from '@/lang'
import { loadLibraryFromCache, useLocalLibrary, fillMissingQualities } from '@/screens/Home/Views/LocalMusic/store'
import {
  buildLibraryAnalysis,
  formatDuration,
  formatSize,
  type LibraryAnalysis as Analysis,
} from '@/utils/playStatsAggregation'
import { QUALITY_COLORS } from '@/utils/qualityBadge'
import SectionCard, { EmptyTip } from '../components/Card'
import DonutChart, { type DonutSegment } from '../components/DonutChart'
import { Kpi, KpiRow } from '../components/Kpi'
import { libraryQualityLabel, qualityRank } from '../components/qualityLabels'
import { CHART_COLORS, useStatsTokens } from '../components/tokens'

export default memo(() => {
  const { s, c } = useStatsTokens()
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
    return buildLibraryAnalysis(library.songs.map((s) => ({ path: s.path, size: s.size, duration: s.duration })))
  }, [library])

  const units = useMemo(
    () => ({ h: t('play_stats_unit_hour'), m: t('play_stats_unit_minute'), s: t('play_stats_unit_second') }),
    [t]
  )

  if (library === null) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={c.accent} />
      </View>
    )
  }

  if (!analysis) {
    return (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: s(12),
          paddingBottom: Math.max(bottomSafePadding, s(24)),
        }}
      >
        <SectionCard title={t('play_stats_library_title')}>
          <EmptyTip text={t('play_stats_library_empty')} />
        </SectionCard>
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
  for (const song of library.songs ?? []) {
    const q = song.quality || 'unknown'
    qualityMap.set(q, (qualityMap.get(q) ?? 0) + 1)
  }
  const qualitySegments: DonutSegment[] = [...qualityMap.entries()]
    .sort((a, b) => qualityRank(a[0]) - qualityRank(b[0]))
    .map(([q, count]) => ({
      key: q,
      label: libraryQualityLabel(q, (key) => t(key)),
      value: count,
      color: QUALITY_COLORS[q] ?? CHART_COLORS[CHART_COLORS.length - 1],
    }))

  const renderLegendValue = (seg: DonutSegment, pct: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(4) }}>
      <Text
        size={12.5}
        color={c.fg}
        numberOfLines={1}
        style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}
      >
        {t('play_stats_songs', { count: seg.value })}
      </Text>
      <Text size={11.5} color={c.fg3} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {`${pct}%`}
      </Text>
    </View>
  )

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: s(12), paddingBottom: Math.max(bottomSafePadding, s(24)) }}
    >
      <SectionCard title={t('play_stats_library_title')}>
        <KpiRow>
          <Kpi value={String(analysis.songCount)} label={t('play_stats_library_song_count')} align="center" />
          <Kpi value={formatSize(analysis.totalSize)} label={t('play_stats_library_total_size')} align="center" />
          <Kpi
            value={formatDuration(analysis.totalDuration, units)}
            label={t('play_stats_library_total_duration')}
            align="center"
          />
        </KpiRow>
      </SectionCard>

      <SectionCard title={t('play_stats_library_format')}>
        <DonutChart
          segments={formatSegments}
          size={116}
          strokeWidth={16}
          centerTitle={String(analysis.songCount)}
          centerSubtitle={t('play_stats_library_song_count')}
          formatValue={renderLegendValue}
        />
      </SectionCard>

      <SectionCard title={t('play_stats_library_quality')}>
        <DonutChart
          segments={qualitySegments}
          size={116}
          strokeWidth={16}
          centerTitle={String(analysis.songCount)}
          centerSubtitle={t('play_stats_library_song_count')}
          formatValue={renderLegendValue}
        />
      </SectionCard>
    </ScrollView>
  )
})
