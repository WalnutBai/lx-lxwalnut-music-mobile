import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { Animated, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import CheckBox from '@/components/common/CheckBox'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import { useStatus } from '@/store/userApi'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { DEFAULT_KEYWORDS, sources } from '@/utils/sourceTest/constants'
import {
  loadSavedIds,
  loadSavedKeywords,
  loadSavedSettings,
  saveIds,
  saveKeywords,
  saveSettings,
} from '@/utils/sourceTest/storage'
import { ID_MODE_HINTS, supportsIdMode } from '@/utils/sourceTest/songById'
import type { SearchMode, SourceKeywords, TestSpeed } from '@/utils/sourceTest/types'
import { useTestRunner } from './useTestRunner'
import ResultView from './ResultView'
import TestLogModal, { type TestLogModalHandle } from './TestLogModal'
import HistoryModal, { type HistoryModalHandle } from './HistoryModal'
import FaqModal, { type FaqModalHandle } from './FaqModal'
import { styles } from './styles'
interface Props {
  standalone?: boolean
}

export default memo(({ standalone = false }: Props) => {
  const t = useI18n()
  const theme = useTheme()
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
  const subContainerOpacity = 30
  const apiStatus = useStatus()

  const subContentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
  const subMatch = subContentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  const subRgb = subMatch ? `${subMatch[1]}, ${subMatch[2]}, ${subMatch[3]}` : '255, 255, 255'

  const supportedSourcesText = useMemo(() => {
    return (
      sources
        .filter((s) => global.lx.qualityList[s.id]?.length > 0)
        .map((s) => s.name)
        .join('、') || t('setting_basic_source_test_none')
    )
  }, [apiStatus, t])

  const [keywords, setKeywords] = useState<SourceKeywords>({ ...DEFAULT_KEYWORDS })
  const [ids, setIds] = useState<SourceKeywords>({ kw: '', kg: '', tx: '', wy: '', mg: '' })
  const [isLoaded, setIsLoaded] = useState(false)
  const [intervalSeconds, setIntervalSeconds] = useState('0')
  const [qualityIntervalSeconds, setQualityIntervalSeconds] = useState('0')
  const [testTimeoutSeconds, setTestTimeoutSeconds] = useState('20')
  const [qualityTimeoutSeconds, setQualityTimeoutSeconds] = useState('5')
  const [testMode, setTestMode] = useState<'single' | 'full'>('single')
  const [testSpeed, setTestSpeed] = useState<TestSpeed>('parallel')
  const [searchMode, setSearchMode] = useState<SearchMode>('name')

  const logModalRef = useRef<TestLogModalHandle>(null)
  const historyModalRef = useRef<HistoryModalHandle>(null)
  const faqModalRef = useRef<FaqModalHandle>(null)

  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const initialExpanded = expandedStatus['setting_source_test'] ?? true
  const [expanded, setExpanded] = useState(initialExpanded)
  const rotateAnimRef = useRef(new Animated.Value(initialExpanded ? 0 : 1))
  const rotateInterpolate = useMemo(
    () =>
      rotateAnimRef.current.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
      }),
    []
  )

  useEffect(() => {
    Animated.spring(rotateAnimRef.current, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded])

  useEffect(() => {
    const load = async () => {
      const [savedKeywords, savedIds, savedSettings] = await Promise.all([
        loadSavedKeywords(),
        loadSavedIds(),
        loadSavedSettings(),
      ])
      setKeywords(savedKeywords)
      setIds(savedIds)
      setIntervalSeconds(savedSettings.intervalSeconds)
      setQualityIntervalSeconds(savedSettings.qualityIntervalSeconds)
      setTestTimeoutSeconds(savedSettings.testTimeoutSeconds)
      setQualityTimeoutSeconds(savedSettings.qualityTimeoutSeconds)
      setTestMode(savedSettings.testMode || 'single')
      setTestSpeed(savedSettings.testSpeed || 'parallel')
      setSearchMode(savedSettings.searchMode || 'name')
      setIsLoaded(true)
    }
    load()
  }, [])

  useEffect(() => {
    if (isLoaded) {
      saveKeywords(keywords)
    }
  }, [keywords, isLoaded])

  useEffect(() => {
    if (isLoaded) {
      saveIds(ids)
    }
  }, [ids, isLoaded])

  useEffect(() => {
    if (isLoaded) {
      saveSettings({
        intervalSeconds,
        qualityIntervalSeconds,
        testTimeoutSeconds,
        qualityTimeoutSeconds,
        testMode,
        testSpeed,
        searchMode,
      })
    }
  }, [
    intervalSeconds,
    qualityIntervalSeconds,
    testTimeoutSeconds,
    qualityTimeoutSeconds,
    testMode,
    testSpeed,
    searchMode,
    isLoaded,
  ])

  const activeKeywords = useMemo(
    () => (searchMode === 'id' ? ids : keywords),
    [searchMode, ids, keywords]
  )

  const handleKeywordChange = useCallback(
    (sourceId: string, value: string) => {
      if (searchMode === 'id') {
        setIds((prev) => ({ ...prev, [sourceId]: value }))
        return
      }
      setKeywords((prev) => ({ ...prev, [sourceId]: value }))
    },
    [searchMode]
  )

  const handleNumericChange = useCallback(
    (setter: Dispatch<SetStateAction<string>>) => (value: string) => {
      setter(value.replace(/[^0-9]/g, ''))
    },
    []
  )

  const handleTestModeChange = useCallback((mode: 'single' | 'full') => {
    setTestMode(mode)
  }, [])

  const {
    results,
    setResults,
    isTesting,
    testingSourceId,
    elapsedTime,
    handleTest,
    handleTestSingleSource,
    handleStop,
  } = useTestRunner({
    keywords: activeKeywords,
    intervalSeconds,
    qualityIntervalSeconds,
    testTimeoutSeconds,
    qualityTimeoutSeconds,
    testMode,
    testSpeed,
    searchMode,
  })

  const openLogModal = () => {
    logModalRef.current?.setVisible(true)
  }

  if (!isLoaded) {
    return null
  }

  return (
    <View
      style={[
        styles.container,
        standalone ? styles.standaloneContainer : null,
        standalone ? null : { backgroundColor: `rgba(${subRgb}, ${subContainerOpacity / 100})` },
      ]}
    >
      {!standalone ? (
        <TouchableOpacity
          style={styles.titleRow}
          onPress={() => {
            const newExpanded = !expanded
            setExpanded(newExpanded)
            const newStatus = { ...expandedStatus, setting_source_test: newExpanded }
            settingAction.updateSetting({ 'common.sectionExpandedStatus': newStatus })
          }}
          activeOpacity={0.7}
        >
          <Text style={[styles.title, { color: theme['c-font'] }]}>
            {t('setting_basic_source_test_title')}
          </Text>
          <View style={styles.iconContainer}>
            <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
              <SvgIcon name="collapse" size={16} color={theme['c-font-label']} />
            </Animated.View>
          </View>
        </TouchableOpacity>
      ) : null}

      {(standalone || expanded) && (
        <>
          <View style={styles.keywordsSection}>
            <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>
              {searchMode === 'id'
                ? t('setting_basic_source_test_ids_title')
                : t('setting_basic_source_test_keywords_title')}
            </Text>
            {sources.map((source) => {
              const idUnsupported = searchMode === 'id' && !supportsIdMode(source.id)
              return (
                <View key={source.id} style={styles.keywordRow}>
                  <Text style={[styles.sourceLabel, { color: theme['c-font'] }]}>
                    {source.name}
                  </Text>
                  <View style={styles.keywordContainer}>
                    <TextInput
                      style={[
                        styles.keywordInput,
                        {
                          color: theme['c-font'],
                          backgroundColor: theme['c-background'],
                          textAlign: 'center',
                        },
                        customFontFamily ? { fontFamily: customFontFamily } : null,
                      ]}
                      placeholder={
                        searchMode === 'id'
                          ? t('setting_basic_source_test_id_placeholder', {
                              name: source.name,
                            })
                          : t('setting_basic_source_test_keyword_placeholder', {
                              name: source.name,
                            })
                      }
                      placeholderTextColor={theme['c-font-label']}
                      placeholderTextStyle={
                        customFontFamily ? { fontFamily: customFontFamily } : undefined
                      }
                      value={activeKeywords[source.id as keyof SourceKeywords]}
                      onChangeText={(value) => handleKeywordChange(source.id, value)}
                      editable={!isTesting && !idUnsupported}
                      clearButtonMode="while-editing"
                    />
                  </View>
                  <View style={styles.singleTestBtnContainer}>
                    <Button
                      onPress={() => handleTestSingleSource(source)}
                      disabled={
                        testingSourceId === source.id ||
                        idUnsupported ||
                        !activeKeywords[source.id as keyof SourceKeywords].trim()
                      }
                      ripple={{ borderless: true, radius: 20 }}
                      style={[
                        styles.singleTestBtn,
                        (testingSourceId === source.id || idUnsupported) &&
                          styles.singleTestBtnDisabled,
                      ]}
                    >
                      {t('setting_basic_source_test_single_btn')}
                    </Button>
                  </View>
                </View>
              )
            })}
            {searchMode === 'id' && (
              <Text
                style={[styles.desc, { color: theme['c-font'], fontSize: 12, marginBottom: 0 }]}
              >
                {t('setting_basic_source_test_id_hint', {
                  tx: ID_MODE_HINTS.tx,
                  wy: ID_MODE_HINTS.wy,
                  kg: ID_MODE_HINTS.kg,
                  mg: ID_MODE_HINTS.mg,
                })}
              </Text>
            )}
          </View>

          <View style={styles.buttonRow}>
            <Button
              onPress={handleTest}
              disabled={isTesting || !Object.values(activeKeywords).some((k) => k.trim())}
              ripple={{ borderless: true, radius: 22 }}
              style={[styles.startTestBtn, isTesting && styles.disabledBtn]}
            >
              {t('setting_basic_source_test_btn')}
            </Button>
            <Button
              onPress={handleStop}
              disabled={!isTesting}
              ripple={{ borderless: true, radius: 22 }}
              style={[styles.stopTestBtn, !isTesting && styles.disabledBtn]}
            >
              {t('setting_basic_source_test_stop_btn')}
            </Button>
            <Button
              onPress={() => faqModalRef.current?.setVisible(true)}
              ripple={{ borderless: true, radius: 18 }}
              style={styles.logBtn}
            >
              {t('setting_basic_source_test_faq_btn')}
            </Button>
          </View>

          <View style={styles.checkboxRow}>
            <Text style={styles.optionGroupLabel}>
              {t('setting_basic_source_test_search_group')}
            </Text>
            <CheckBox
              check={searchMode === 'name'}
              onChange={(check) => {
                if (check) setSearchMode('name')
              }}
              label={t('setting_basic_source_test_search_by_name')}
              disabled={isTesting}
              size={0.8}
            />
            <CheckBox
              check={searchMode === 'id'}
              onChange={(check) => {
                if (check) setSearchMode('id')
              }}
              label={t('setting_basic_source_test_search_by_id')}
              disabled={isTesting}
              size={0.8}
            />
          </View>

          <View style={[styles.checkboxRow, styles.checkboxRowTight]}>
            <Text style={styles.optionGroupLabel}>{t('setting_basic_source_test_mode')}</Text>
            <CheckBox
              check={testMode === 'single'}
              onChange={(check) => {
                if (check) handleTestModeChange('single')
              }}
              label={t('setting_basic_source_test_mode_highest_quality')}
              disabled={isTesting}
              size={0.8}
            />
            <CheckBox
              check={testMode === 'full'}
              onChange={(check) => {
                if (check) handleTestModeChange('full')
              }}
              label={t('setting_basic_source_test_mode_global')}
              disabled={isTesting}
              size={0.8}
            />
          </View>

          <View style={[styles.checkboxRow, styles.checkboxRowCompact]}>
            <Text style={styles.optionGroupLabel}>
              {t('setting_basic_source_test_speed_group')}
            </Text>
            <CheckBox
              check={testSpeed === 'serial'}
              onChange={(check) => {
                if (check) setTestSpeed('serial')
              }}
              label={t('setting_basic_source_test_speed_serial')}
              disabled={isTesting}
              size={0.8}
            />
            <CheckBox
              check={testSpeed === 'parallel'}
              onChange={(check) => {
                if (check) setTestSpeed('parallel')
              }}
              label={t('setting_basic_source_test_speed_parallel')}
              disabled={isTesting}
              size={0.8}
            />
          </View>

          <Text style={[styles.desc, { color: theme['c-font'], fontSize: 14 }]}>
            {t('setting_basic_source_test_supported_platforms', {
              platforms: supportedSourcesText,
            })}
          </Text>

          <View style={styles.settingsRow}>
            <Text style={styles.settingsLabel} numberOfLines={1}>
              {t('setting_basic_source_test_timeout_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  backgroundColor: theme['c-background'],
                  textAlign: 'center',
                },
                customFontFamily ? { fontFamily: customFontFamily } : null,
              ]}
              placeholder="20"
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
              value={testTimeoutSeconds}
              onChangeText={handleNumericChange(setTestTimeoutSeconds)}
              keyboardType="number-pad"
              maxLength={5}
              editable={!isTesting}
            />
          </View>

          <View style={[styles.settingsRow, styles.settingsRowCompact]}>
            <Text style={styles.settingsLabel} numberOfLines={1}>
              {t('setting_basic_source_test_quality_timeout_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  backgroundColor: theme['c-background'],
                  textAlign: 'center',
                },
                customFontFamily ? { fontFamily: customFontFamily } : null,
              ]}
              placeholder="5"
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
              value={qualityTimeoutSeconds}
              onChangeText={handleNumericChange(setQualityTimeoutSeconds)}
              keyboardType="number-pad"
              maxLength={5}
              editable={!isTesting}
            />
          </View>

          <View style={[styles.settingsRow, styles.settingsRowCompact]}>
            <Text style={styles.settingsLabel} numberOfLines={1}>
              {t('setting_basic_source_test_platform_interval_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  backgroundColor: theme['c-background'],
                  textAlign: 'center',
                },
                customFontFamily ? { fontFamily: customFontFamily } : null,
              ]}
              placeholder="0"
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
              value={intervalSeconds}
              onChangeText={handleNumericChange(setIntervalSeconds)}
              keyboardType="number-pad"
              maxLength={5}
              editable={!isTesting}
            />
          </View>

          <View style={[styles.settingsRow, styles.settingsRowCompact]}>
            <Text style={styles.settingsLabel} numberOfLines={1}>
              {t('setting_basic_source_test_quality_interval_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  backgroundColor: theme['c-background'],
                  textAlign: 'center',
                },
                customFontFamily ? { fontFamily: customFontFamily } : null,
              ]}
              placeholder="0"
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
              value={qualityIntervalSeconds}
              onChangeText={handleNumericChange(setQualityIntervalSeconds)}
              keyboardType="number-pad"
              maxLength={5}
              editable={!isTesting}
            />
          </View>

          <View style={styles.checkboxRow}>
            <Button
              onPress={openLogModal}
              ripple={{ borderless: true, radius: 18 }}
              style={styles.logBtn}
            >
              {t('setting_basic_source_test_log_btn')}
            </Button>
            <Button
              onPress={() => historyModalRef.current?.setVisible(true)}
              ripple={{ borderless: true, radius: 18 }}
              style={styles.logBtn}
            >
              {t('setting_basic_source_test_history_btn')}
            </Button>
          </View>

          {results.length > 0 && (
            <ResultView
              results={results}
              isTesting={isTesting}
              elapsedTime={elapsedTime}
              onClear={() => setResults([])}
            />
          )}

          <TestLogModal ref={logModalRef} />
          <HistoryModal ref={historyModalRef} />
          <FaqModal ref={faqModalRef} />
        </>
      )}
    </View>
  )
})
