import { memo, useEffect, useMemo } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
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
import DonutChart, { type DonutSegment } from '../components/DonutChart'
import { Bar, HAIR, KpiGrid, Latin, Mono, fmtInt, type KpiItem } from '../components/AkBits'

const QUALITY_LABEL: Record<string, string> = {
  master: 'MASTER',
  atmos_plus: 'ATMOS+',
  atmos: 'ATMOS',
  hires: 'HI-RES',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
  low: 'LOW',
  lossless: 'LOSSLESS',
  unknown: 'UNKNOWN',
}

const QUALITY_ORDER = ['master', 'atmos_plus', 'atmos', 'hires', 'flac', '320k', '192k', '128k']

const DistRow = memo(({ label, value, pct }: { label: string; value: string; pct: number }) => {
  const { ak, s } = useAk()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: s(3.5) }}>
      <Latin size={8} style={{ width: s(46) }}>
        {label}
      </Latin>
      <Bar pct={pct} height={3} style={{ flex: 1, marginHorizontal: s(7) }} />
      <Mono size={10} weight="700" color={ak.fg} style={{ width: s(38), textAlign: 'right' }}>
        {value}
      </Mono>
    </View>
  )
})

export default memo(() => {
  const { ak, s } = useAk()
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

  const qualitySegments = useMemo<DonutSegment[]>(() => {
    const map = new Map<string, number>()
    for (const song of library?.songs ?? []) {
      const q = song.quality
      if (!q) continue
      map.set(q, (map.get(q) ?? 0) + 1)
    }
    return [...map.entries()]
      .sort((a, b) => {
        const ia = a[0] === 'unknown' ? QUALITY_ORDER.length : QUALITY_ORDER.indexOf(a[0])
        const ib = b[0] === 'unknown' ? QUALITY_ORDER.length : QUALITY_ORDER.indexOf(b[0])
        if (ia === -1 || ib === -1) return String(a[0]).localeCompare(String(b[0]))
        return ia - ib
      })
      .map(([q, count]) => ({
        key: q,
        label: QUALITY_LABEL[q] ?? (q === 'unknown' ? 'UNKNOWN' : q.toUpperCase()),
        value: count,
      }))
  }, [library])

  const artists = useMemo(() => {
    const list = library?.artists ? library.artists.slice() : []
    list.sort((a, b) => b.songCount - a.songCount)
    return list.slice(0, 5)
  }, [library])

  if (library === null) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={ak.accent} />
      </View>
    )
  }

  if (!analysis) {
    return (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: s(11), paddingBottom: bottomSafePadding + s(11) }}
      >
        <Card latin="LIBRARY" title={t('play_stats_library_title')}>
          <EmptyTip text={t('play_stats_library_empty')} />
        </Card>
      </ScrollView>
    )
  }

  const sizeParts = formatSize(analysis.totalSize).split(' ')
  const sizeValue = sizeParts[0] ?? '0'
  const sizeUnit = sizeParts[1] ?? 'B'
  const kpis: KpiItem[] = [
    { label: 'TRACKS', value: fmtInt(analysis.songCount), unit: 'TRK' },
    { label: 'SIZE', value: sizeValue, unit: sizeUnit },
    {
      label: 'DURATION',
      value: String(Math.round((analysis.totalDuration / 3600) * 10) / 10),
      unit: 'H',
    },
  ]

  const formatTotal = Math.max(analysis.songCount, 1)
  const artistsMax = artists.length ? Math.max(artists[0].songCount, 1) : 1

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: s(11), paddingBottom: bottomSafePadding + s(11) }}
    >
      <Card
        latin="LIBRARY"
        title={t('play_stats_library_title')}
        right={
          <Mono
            size={8}
            weight="600"
            color={ak.fgSubtle}
          >{`${fmtInt(analysis.songCount)} TRK`}</Mono>
        }
        style={{ marginBottom: s(9) }}
      >
        <KpiGrid items={kpis} cols={3} />
      </Card>

      <Card
        latin="QUALITY"
        title={t('play_stats_library_quality')}
        right={<Latin size={8}>{'BY COUNT'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        {qualitySegments.length ? (
          <DonutChart
            segments={qualitySegments}
            centerTitle={fmtInt(analysis.songCount)}
            centerSubtitle="TRACKS"
            formatValue={(seg) => t('play_stats_songs', { count: seg.value })}
          />
        ) : (
          <EmptyTip text={t('play_stats_no_data')} />
        )}

        <View style={{ marginTop: s(8) }}>
          {analysis.qualities.slice(0, 7).map((item) => (
            <DistRow
              key={item.key}
              label={QUALITY_LABEL[item.key] ?? item.key.toUpperCase()}
              value={fmtInt(item.count)}
              pct={item.ratio * 100}
            />
          ))}
        </View>
      </Card>

      <Card
        latin="FORMAT"
        title={t('play_stats_library_format')}
        right={<Latin size={8}>{'BY TRACKS'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        <View style={{ flexDirection: 'row', borderWidth: HAIR, borderColor: ak.borderStrong }}>
          {analysis.formats.slice(0, 6).map((item, index) => (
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
              <Latin size={8}>{item.label}</Latin>
              <Mono size={12} weight="800" color={ak.accent} style={{ marginTop: s(1) }}>
                {fmtInt(item.count)}
              </Mono>
              <Bar pct={(item.count / formatTotal) * 100} height={2} style={{ marginTop: s(3) }} />
            </View>
          ))}
        </View>
      </Card>

      <Card
        latin="ARTISTS"
        title={t('play_stats_preference_artist')}
        right={<Latin size={8}>{'TOP 5'}</Latin>}
      >
        {artists.length ? (
          artists.map((item, index) => (
            <View
              key={item.name}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                paddingVertical: s(6),
                borderBottomWidth: index === artists.length - 1 ? 0 : HAIR,
                borderBottomColor: ak.borderSubtle,
              }}
            >
              <Mono
                size={11}
                weight="800"
                color={index < 3 ? ak.accent : ak.fgSubtle}
                style={{ width: s(22) }}
              >
                {index < 9 ? `0${index + 1}` : String(index + 1)}
              </Mono>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                  <Text
                    size={12}
                    color={ak.fg}
                    numberOfLines={1}
                    style={{ flexShrink: 1, fontWeight: '600' }}
                  >
                    {item.name}
                  </Text>
                  <View style={{ flex: 1 }} />
                  <Mono size={10} weight="600" color={ak.fgMuted}>
                    {t('play_stats_songs', { count: item.songCount })}
                  </Mono>
                </View>
                <Bar
                  pct={(item.songCount / artistsMax) * 100}
                  height={2}
                  style={{ marginTop: s(5) }}
                />
              </View>
            </View>
          ))
        ) : (
          <EmptyTip text={t('play_stats_no_data')} />
        )}
      </Card>
    </ScrollView>
  )
})
