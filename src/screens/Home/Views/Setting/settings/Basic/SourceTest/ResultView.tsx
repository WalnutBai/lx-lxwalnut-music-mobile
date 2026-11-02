import { useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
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

interface CardProps {
  result: TestResult
}

const SourceResultCard = ({ result }: CardProps) => {
  const t = useI18n()
  const theme = useTheme()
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

  return (
    <View style={styles.resultItem}>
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
        <View style={styles.errorContainer}>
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
              ? { borderLeftColor: activeColor, backgroundColor: `${activeColor}14` }
              : null,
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
                    active ? { backgroundColor: `${color}22` } : null,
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
            const color = BUCKET_COLORS[bucket ?? entry.bucket]
            const text = bucket ? (entry.bucketTexts?.[bucket] ?? entry.actual) : entry.actual
            return (
              <View key={quality} style={styles.fullResultRow}>
                <Text
                  style={[styles.fullResultQuality, { color: QUALITY_COLORS[quality] || '#888' }]}
                >
                  {getQualityLabel(quality)}
                </Text>
                <Text style={styles.fullResultArrow}>--&gt;</Text>
                <View
                  style={[styles.tierBadge, { borderColor: color, backgroundColor: `${color}14` }]}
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
      <View style={styles.resultList}>
        {results.map((result) => (
          <SourceResultCard key={result.source} result={result} />
        ))}
      </View>
    </View>
  )
}

export default ResultView
