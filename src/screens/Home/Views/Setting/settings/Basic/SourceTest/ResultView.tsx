import { useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { getQualityLabel, QUALITY_COLORS, qualityLevels } from '@/utils/sourceTest/constants'
import type { ResultBucket, TestResult } from '@/utils/sourceTest/types'
import { styles } from './styles'

interface ResultViewProps {
  results: TestResult[]
  isTesting?: boolean
  elapsedTime?: number
  onClear?: () => void
}

const BUCKETS: ResultBucket[] = ['pass', 'downgrade', 'warn', 'error']

const BUCKET_COLORS: Record<ResultBucket, string> = {
  pass: '#52c41a',
  downgrade: '#ffc107',
  warn: '#faad14',
  error: '#f5222d',
}

const BUCKET_LABEL_KEY = {
  pass: 'setting_basic_source_test_bucket_pass',
  downgrade: 'setting_basic_source_test_bucket_downgrade',
  warn: 'setting_basic_source_test_bucket_warn',
  error: 'setting_basic_source_test_bucket_error',
} as const

/** `#rrggbb` / `rgb()` / `rgba()` → [r,g,b] */
const parseRgb = (color: string): [number, number, number] | null => {
  const c = (color || '').trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(c)
  if (hex) {
    const h = hex[1]
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ]
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(c)
  if (hex3) {
    const h = hex3[1]
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ]
  }
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c)
  if (rgb) return [Math.round(+rgb[1]), Math.round(+rgb[2]), Math.round(+rgb[3])]
  return null
}

const solidTint = (color: string, ratio: number, baseColor: string): string => {
  const fg = parseRgb(color)
  const bg = parseRgb(baseColor) ?? [24, 24, 24]
  if (!fg) return color
  const mix = (a: number, b: number) => Math.round(a * ratio + b * (1 - ratio))
  return `rgb(${mix(fg[0], bg[0])}, ${mix(fg[1], bg[1])}, ${mix(fg[2], bg[2])})`
}

interface CardProps {
  result: TestResult
}

const SourceResultCard = ({ result }: CardProps) => {
  const t = useI18n()
  const theme = useTheme()
  if (__DEV__) console.log('[TEST][result_card] left_quality_block_loaded')
  
  const surface = useSurface()
  const [bucket, setBucket] = useState<ResultBucket | null>(null)

  const statusColorMap: Record<TestResult['status'], string> = {
    pending: theme['c-font-label'],
    testing: theme['c-warning'],
    success: theme['c-success'],
    failed: theme['c-error'],
  }

  const statusTextMap: Record<TestResult['status'], string> = {
    pending: t('setting_basic_source_test_status_pending'),
    testing: t('setting_basic_source_test_running'),
    success: '[OK]',
    failed: '[FAIL]',
  }

  const fullResults = result.fullResults
  const stats = result.fullStats
  const entries = fullResults
    ? qualityLevels
        .map((quality) => ({ quality, entry: fullResults[quality] }))
        .filter(({ entry }) => !!entry)
    : []
  const visibleEntries = bucket
    ? entries.filter(({ entry }) => entry.buckets.includes(bucket))
    : entries

  const activeColor = bucket ? BUCKET_COLORS[bucket] : null
  
  const pageBase = theme['c-page-base']

  return (
    <View
      style={[
        styles.resultItem,
        localStyles.card,
        {
          
          backgroundColor: surface.surface,
          borderColor: surface.border,
        },
      ]}
    >
      <View style={styles.resultHeader}>
        <Text style={[styles.resultName, { color: theme['c-font'] }]}>{result.name}</Text>
        <Text style={[styles.resultStatus, { color: statusColorMap[result.status] }]}>
          {statusTextMap[result.status]}
        </Text>
      </View>
      {result.status === 'testing' && (
        <View style={styles.testingContainer}>
          <Text style={[styles.testingText, { color: theme['c-warning'] }]}>
            {result.progress || t('setting_basic_source_test_progress', { name: result.name })}
          </Text>
        </View>
      )}
      {result.searchedSong && (
        <Text style={[styles.resultSong, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_found_song', { song: result.searchedSong })}
          {result.searchNote ? `（${result.searchNote}）` : ''}
          {result.delay != null
            ? `  ${t('setting_basic_source_test_delay', { seconds: (result.delay / 1000).toFixed(1) })}`
            : ''}
        </Text>
      )}
      {result.status === 'failed' && !result.maxQuality && (
        <View
          style={[
            styles.errorContainer,
            
            { backgroundColor: solidTint('#E74C3C', 0.18, pageBase) },
          ]}
        >
          <Text style={styles.errorText}>
            {result.message || t('setting_basic_source_test_not_supported')}
          </Text>
        </View>
      )}
      {result.status !== 'failed' && result.message && !result.maxQuality && (
        <Text style={[styles.resultMessage, { color: statusColorMap[result.status] }]}>
          {result.message}
        </Text>
      )}
      {result.maxQuality &&
        (() => {
          const displayQuality = result.maxQuality.startsWith('suspected_')
            ? result.maxQuality.replace('suspected_', '')
            : result.maxQuality
          const isSuspected = result.maxQuality.startsWith('suspected_')
          const qualityLabel = isSuspected
            ? t('setting_basic_source_test_suspected', { quality: getQualityLabel(displayQuality) })
            : getQualityLabel(displayQuality)
          return (
            <>
              <Text style={[styles.resultMessage, { color: theme['c-font'] }]}>
                {t('setting_basic_source_test_max_quality', { quality: qualityLabel })}
              </Text>
              <View
                style={[
                  styles.qualityBadge,
                  { backgroundColor: QUALITY_COLORS[displayQuality] || '#ccc' },
                ]}
              >
                <Text style={styles.qualityBadgeText}>{qualityLabel}</Text>
              </View>
            </>
          )
        })()}

      {stats && entries.length > 0 && (
        <View
          style={[
            styles.bucketContainer,
            activeColor
              ? {
                  borderLeftColor: activeColor,
                  
                  backgroundColor: solidTint(activeColor, 0.2, pageBase),
                }
              : {
                  backgroundColor: solidTint('#808080', 0.14, pageBase),
                  borderLeftColor: solidTint('#808080', 0.55, pageBase),
                },
          ]}
        >
          <View style={styles.bucketRow}>
            {BUCKETS.map((item) => {
              const count = stats[item] ?? 0
              const active = bucket === item
              const color = BUCKET_COLORS[item]
              return (
                <TouchableOpacity
                  key={item}
                  activeOpacity={0.7}
                  onPress={() => setBucket(active ? null : item)}
                  style={[
                    styles.bucketCell,
                    { borderColor: count > 0 ? color : 'rgba(128,128,128,0.3)' },
                    
                    
                    active
                      ? { backgroundColor: solidTint(color, 0.32, pageBase) }
                      : { backgroundColor: solidTint(color, 0.16, pageBase) },
                    count === 0 ? styles.bucketCellEmpty : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.bucketLabel,
                      { color: count > 0 ? color : theme['c-font-label'] },
                    ]}
                  >
                    {t(BUCKET_LABEL_KEY[item])}
                  </Text>
                  <Text
                    style={[
                      styles.bucketCount,
                      { color: count > 0 ? color : theme['c-font-label'] },
                    ]}
                  >
                    {count}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
          <Text style={[styles.tiersSummary, { color: theme['c-font-label'] }]}>
            {bucket
              ? t('setting_basic_source_test_tiers_filtered', {
                  bucket: t(BUCKET_LABEL_KEY[bucket]),
                  count: visibleEntries.length,
                })
              : t('setting_basic_source_test_tiers_all', { count: entries.length })}
          </Text>

          {visibleEntries.map(({ quality, entry }) => {
            const severity = (['error', 'warn', 'downgrade', 'pass'] as const).find((item) =>
              entry.buckets.includes(item)
            )
            const activeBucket = bucket ?? severity ?? entry.bucket
            const color = BUCKET_COLORS[activeBucket]
            const detail = entry.bucketTexts?.[activeBucket]
            const text = bucket ? (detail ?? entry.actual) : (detail ?? entry.actual)
            return (
              <View key={quality} style={styles.fullResultRow}>
                <View
                  style={[
                    styles.qualityChip,
                    {
                      
                      backgroundColor: solidTint(
                        QUALITY_COLORS[quality] || '#888888',
                        0.26,
                        pageBase
                      ),
                      borderColor: QUALITY_COLORS[quality] || '#888888',
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <Text
                    style={[styles.fullResultQuality, { color: QUALITY_COLORS[quality] || '#888' }]}
                  >
                    {getQualityLabel(quality)}
                  </Text>
                </View>
                <Text style={styles.fullResultArrow}>--&gt;</Text>
                <View
                  style={[
                    styles.tierBadge,
                    {
                      
                      backgroundColor: solidTint(color, 0.18, pageBase),
                      borderColor: color,
                    },
                  ]}
                >
                  <Text style={[styles.tierBadgeText, { color }]}>{text}</Text>
                </View>
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}

const ResultView = ({ results, isTesting = false, elapsedTime = 0, onClear }: ResultViewProps) => {
  const t = useI18n()
  const theme = useTheme()

  return (
    <View style={styles.resultSection}>
      <View style={styles.resultHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_result_title')}
        </Text>
        {onClear ? (
          <Button onPress={onClear} style={styles.clearResultBtn}>
            {t('setting_basic_source_test_clear')}
          </Button>
        ) : null}
      </View>
      {isTesting && (
        <Text style={[styles.elapsedTimeText, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_elapsed', { seconds: elapsedTime })}
        </Text>
      )}
      {}
      <View style={[styles.resultList, localStyles.listPlain]}>
        {results.map((result) => (
          <SourceResultCard key={result.source} result={result} />
        ))}
      </View>
    </View>
  )
}

const localStyles = StyleSheet.create({
  
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    marginBottom: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  
  listPlain: {
    backgroundColor: 'transparent',
    padding: 0,
  },
})

export default ResultView
