import { View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { getQualityLabel, QUALITY_COLORS, qualityLevels } from '@/utils/sourceTest/constants'
import type { TestResult } from '@/utils/sourceTest/types'
import { styles } from './styles'

interface ResultViewProps {
  results: TestResult[]
  testMode: 'single' | 'full'
  showErrors: boolean
  showDowngrades: boolean
  isTesting: boolean
  elapsedTime: number
  onClear: () => void
}

const ResultView = ({ results, testMode, showErrors, showDowngrades, isTesting, elapsedTime, onClear }: ResultViewProps) => {
  const t = useI18n()
  const theme = useTheme()

  const statusColorMap: Record<TestResult['status'], string> = {
    pending: theme['c-font-label'],
    testing: theme['c-warning'],
    success: theme['c-success'],
    failed: theme['c-error'],
  }

  const statusTextMap: Record<TestResult['status'], string> = {
    pending: '等待测试',
    testing: '测试中...',
    success: '[OK]',
    failed: '[FAIL]',
  }

  return (
    <View style={styles.resultSection}>
      <View style={styles.resultHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_result_title')}
        </Text>
        <Button
          onPress={onClear}
          style={styles.clearResultBtn}
        >
          清空
        </Button>
      </View>
      {isTesting && (
        <Text style={[styles.elapsedTimeText, { color: theme['c-font-label'] }]}>
          总耗时: {elapsedTime}s
        </Text>
      )}
      <View style={styles.resultList}>
        {results.map((result) => (
          <View key={result.source} style={styles.resultItem}>
            <View style={styles.resultHeader}>
              <Text style={[styles.resultName, { color: theme['c-font'] }]}>
                {result.name}
              </Text>
              <Text style={[styles.resultStatus, { color: statusColorMap[result.status] }]}>
                {statusTextMap[result.status]}
              </Text>
            </View>
            {result.status === 'testing' && (
              <View style={styles.testingContainer}>
                <Text style={[styles.testingText, { color: theme['c-warning'] }]}>
                  {result.progress || `正在测试 ${result.name}...`}
                </Text>
              </View>
            )}
            {result.searchedSong && (
              <Text style={[styles.resultSong, { color: theme['c-font-label'] }]}>
                找到: {result.searchedSong}
              </Text>
            )}
            {result.status === 'failed' && (testMode !== 'full' || result.fullStats?.error === qualityLevels.length) && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>
                  {result.message || '不支持该平台'}
                </Text>
              </View>
            )}
            {result.status !== 'failed' && result.message && !result.maxQuality && (
              <Text style={[styles.resultMessage, { color: statusColorMap[result.status] }]}>
                {result.message}
              </Text>
            )}
            {result.maxQuality && (() => {
              const displayQuality = result.maxQuality.startsWith('suspected_')
                ? result.maxQuality.replace('suspected_', '')
                : result.maxQuality
              const isSuspected = result.maxQuality.startsWith('suspected_')
              const qualityLabel = isSuspected
                ? `疑似${getQualityLabel(displayQuality)}`
                : getQualityLabel(displayQuality)
              return (
                <>
                  <Text style={[styles.resultMessage, { color: theme['c-font'] }]}>
                    实际最高音质: {qualityLabel}
                  </Text>
                  <View style={[styles.qualityBadge, { backgroundColor: QUALITY_COLORS[displayQuality] || '#ccc' }]}>
                    <Text style={styles.qualityBadgeText}>{qualityLabel}</Text>
                  </View>
                </>
              )
            })()}
            {result.fullResults && Object.keys(result.fullResults).length > 0 && (
              <View style={[
                result.fullStats?.error === qualityLevels.length ? styles.errorContainer : styles.fullResultContainer,
              ]}>
                {result.fullStats && (
                  <Text style={styles.fullStatsBarText}>
                    <Text style={{ color: '#52c41a' }}>通过：{result.fullStats.pass}</Text>
                    {'  '}<Text style={{ color: '#ffc107' }}>降级：{result.fullStats.warn}</Text>
                    {'  '}<Text style={{ color: '#f5222d' }}>错误：{result.fullStats.error}</Text>
                  </Text>
                )}
                {qualityLevels.map(q => {
                  const r = result.fullResults[q]
                  if (!r) return null
                  const qualityLabel = getQualityLabel(q)
                  const actualText = r.passed ? qualityLabel : (r.actual || '未知')
                  const actualColor = r.passed
                    ? (QUALITY_COLORS[q] || '#52c41a')
                    : (r.category === 'warn' ? '#faad14' : '#f5222d')
                  return (
                    <View key={q} style={styles.fullResultRow}>
                      <Text style={[styles.fullResultQuality, { color: QUALITY_COLORS[q] || '#888' }]}>
                        {qualityLabel}
                      </Text>
                      <Text style={styles.fullResultArrow}>--&gt;</Text>
                      <Text style={[styles.fullResultActual, { color: actualColor }]}>{actualText}</Text>
                    </View>
                  )
                })}
              </View>
            )}
            {testMode !== 'full' && showErrors && result.encryptedWarnings && result.encryptedWarnings.length > 0 && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>[WARN] 加密警告</Text>
                {(() => {
                  const highestWarning = result.encryptedWarnings.find((w: string) => w.includes('检测到最高音质'))
                  const otherWarnings = result.encryptedWarnings.filter((w: string) => !w.includes('检测到最高音质'))
                  return (
                    <>
                      {highestWarning && (
                        <Text style={styles.errorText}>[WARN] {highestWarning}</Text>
                      )}
                      {otherWarnings.map((warning: string, index: number) => (
                        <Text key={`enc-${index}`} style={styles.errorText}>
                          [WARN] {warning}
                        </Text>
                      ))}
                    </>
                  )
                })()}
              </View>
            )}
            {testMode !== 'full' && showErrors && result.pluginBugIssues && result.pluginBugIssues.length > 0 && (
              <View style={styles.errorContainer}>
                {result.pluginBugIssues.map((warning, index) => (
                  <Text key={`bug-${index}`} style={styles.errorText}>
                    [WARN] {warning}
                  </Text>
                ))}
              </View>
            )}
            {testMode !== 'full' && showDowngrades && result.warnings && result.warnings.length > 0 && (
              <View style={styles.warningContainer}>
                <Text style={styles.warningText}>[WARN] 音质降级</Text>
                {result.warnings.map((warning, index) => (
                  <Text key={index} style={styles.warningText}>
                    [WARN] {warning}
                  </Text>
                ))}
              </View>
            )}
            {testMode !== 'full' && showDowngrades && result.typeDowngradeWarnings && result.typeDowngradeWarnings.length > 0 && (
              <View style={styles.warningContainer}>
                <Text style={styles.warningText}>[WARN] 类型降级</Text>
                {result.typeDowngradeWarnings.map((warning, index) => (
                  <Text key={index} style={styles.warningText}>
                    [WARN] {warning}
                  </Text>
                ))}
              </View>
            )}
            {testMode !== 'full' && showErrors && result.permissionWarnings && result.permissionWarnings.length > 0 && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>[WARN] 权限警告</Text>
                {result.permissionWarnings.map((warning, index) => (
                  <Text key={`perm-${index}`} style={styles.errorText}>
                    [WARN] {warning}
                  </Text>
                ))}
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  )
}

export default ResultView
