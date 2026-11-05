import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import {
  Animated,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import CheckBox from '@/components/common/CheckBox'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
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

/**
 * 玻璃卡片容器（2026-11-03 用户要求把音源测试拆成四块）：
 * 与侧栏 / 我的 / 搜索页同一个面（`useSurface().surface`）+ hairline 描边 + 圆角 12。
 */
const Card = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const surface = useSurface()
  return (
    <View
      style={[
        localStyles.card,
        {
          backgroundColor: surface.surface,
          borderColor: surface.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export default memo(({ standalone = false }: Props) => {
  const t = useI18n()
  const theme = useTheme()
  const surface = useSurface()
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
  const subContainerOpacity = 30
  const apiStatus = useStatus()

  const subContentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
  const subMatch = subContentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  const subRgb = subMatch ? `${subMatch[1]}, ${subMatch[2]}, ${subMatch[3]}` : '255, 255, 255'

  const supportedSourcesText = useMemo(() => {
    return (
      sources
        // `qualityList` 在音源初始化完成前可能整个是 undefined（不是空对象），
        // 直接下标会抛 TypeError —— 页面就会"打不开"。这里两层可选链。
        .filter((s) => (global.lx.qualityList?.[s.id]?.length ?? 0) > 0)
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
          {/* 搜索部分：5 个平台的输入行统一装进一张玻璃卡 */}
          <Card style={localStyles.cardSpacing}>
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
                          // 与全站输入框同一套：主题「输入框背景色」+ 圆角（原来用的是页面底，看着像"没底座"）
              backgroundColor: theme['c-primary-input-background'],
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

          {/*
            2026-11-03 用户：「把『当前音源支持平台』放到各平台搜索关键词下面」。
            挪进第一张卡片、紧贴关键词列表底部（并加一条分隔线，与输入行区分）。
          */}
          <View style={[localStyles.divider, { backgroundColor: theme['c-border-background'] }]} />
          <Text style={[styles.desc, { color: theme['c-font-label'], fontSize: 13, marginBottom: 0 }]}>
            {t('setting_basic_source_test_supported_platforms', {
              platforms: supportedSourcesText,
            })}
          </Text>
          </Card>

          {/*
            2026-11-03 用户要求「开始 → 测试速度这一层，内容先居中，再放开始/终止」：
            搜索方式 / 测试模式 / 测试速度 三行先居中排布，按钮放在它们下面。
          */}
          <Card style={localStyles.cardSpacing}>
          {/*
            三行选项：**左对齐**（标签固定列宽 80 → 右侧两列勾选在各个行之间对齐）。
            之前给整块加了 `alignItems: center`，行宽被压成"内容宽度"，
            `CheckBox` 内部的 `flexShrink: 1` 就把"串行 / 并行"压成了一个字。
          */}
          <View style={styles.checkboxRow}>
            <Text style={styles.optionGroupLabel}>
              {t('setting_basic_source_test_search_group')}
            </Text>
            <View style={localStyles.optionCol}>
              <CheckBox
                check={searchMode === 'name'}
                onChange={(check) => {
                  if (check) setSearchMode('name')
                }}
                label={t('setting_basic_source_test_search_by_name')}
                disabled={isTesting}
                size={0.8}
              />
            </View>
            <View style={localStyles.optionCol}>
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
          </View>

          <View style={[styles.checkboxRow, styles.checkboxRowTight]}>
            <Text style={styles.optionGroupLabel}>{t('setting_basic_source_test_mode')}</Text>
            <View style={localStyles.optionCol}>
              <CheckBox
                check={testMode === 'single'}
                onChange={(check) => {
                  if (check) handleTestModeChange('single')
                }}
                label={t('setting_basic_source_test_mode_highest_quality')}
                disabled={isTesting}
                size={0.8}
              />
            </View>
            <View style={localStyles.optionCol}>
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
          </View>

          <View style={[styles.checkboxRow, styles.checkboxRowCompact]}>
            <Text style={styles.optionGroupLabel}>
              {t('setting_basic_source_test_speed_group')}
            </Text>
            <View style={localStyles.optionCol}>
              <CheckBox
                check={testSpeed === 'serial'}
                onChange={(check) => {
                  if (check) setTestSpeed('serial')
                }}
                label={t('setting_basic_source_test_speed_serial')}
                disabled={isTesting}
                size={0.8}
              />
            </View>
            <View style={localStyles.optionCol}>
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
          </View>

          {/* 开始 / 终止：紧跟在居中的选项组之后 */}
          <View style={localStyles.actionRow}>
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
          </View>

          {/* 分隔线：后半段（超时 / 间隔 / 常用入口）留在这同一张卡片里 */}
          <View style={[localStyles.divider, { backgroundColor: theme['c-border-background'] }]} />

          <View style={styles.settingsRow}>
            <Text style={styles.settingsLabel}>
              {t('setting_basic_source_test_timeout_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  // 与全站输入框同一套：主题「输入框背景色」+ 圆角（原来用的是页面底，看着像"没底座"）
              backgroundColor: theme['c-primary-input-background'],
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
            <Text style={styles.settingsLabel}>
              {t('setting_basic_source_test_quality_timeout_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  // 与全站输入框同一套：主题「输入框背景色」+ 圆角（原来用的是页面底，看着像"没底座"）
              backgroundColor: theme['c-primary-input-background'],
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
            <Text style={styles.settingsLabel}>
              {t('setting_basic_source_test_platform_interval_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  // 与全站输入框同一套：主题「输入框背景色」+ 圆角（原来用的是页面底，看着像"没底座"）
              backgroundColor: theme['c-primary-input-background'],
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
            <Text style={styles.settingsLabel}>
              {t('setting_basic_source_test_quality_interval_seconds')}
            </Text>
            <TextInput
              style={[
                styles.settingsInput,
                {
                  color: theme['c-font'],
                  // 与全站输入框同一套：主题「输入框背景色」+ 圆角（原来用的是页面底，看着像"没底座"）
              backgroundColor: theme['c-primary-input-background'],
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

          {/*
            常见问题 / 测试日志 / 测试记录：
            「新建歌单」同款胶囊按钮，并入上面那张卡片（用户：2/3/4 合成一张）。
          */}
          <View style={[localStyles.divider, { backgroundColor: theme['c-border-background'] }]} />
            <View style={localStyles.pillRow}>
              {[
                {
                  key: 'faq',
                  label: t('setting_basic_source_test_faq_btn'),
                  onPress: () => faqModalRef.current?.setVisible(true),
                },
                {
                  key: 'log',
                  label: t('setting_basic_source_test_log_btn'),
                  onPress: openLogModal,
                },
                {
                  key: 'history',
                  label: t('setting_basic_source_test_history_btn'),
                  onPress: () => historyModalRef.current?.setVisible(true),
                },
              ].map((item) => (
                <TouchableOpacity
                  key={item.key}
                  onPress={item.onPress}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  style={[
                    localStyles.pill,
                    {
                      backgroundColor: surface.surface,
                      borderColor: surface.border,
                    },
                  ]}
                >
                  <Text size={12} color={theme['c-primary']}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </Card>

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

/** 本页自用样式（玻璃卡 / 居中 / 胶囊按钮） */
const localStyles = StyleSheet.create({
  /** 玻璃卡片：圆角 12 + 内距 12 + 上下间距 */
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  cardSpacing: { marginTop: 0 },
  /** 卡内分隔线：上半段（选项/按钮）与下半段（平台/超时/入口）之间 */
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 12,
  },
  /**
   * 选项行右侧的勾选列：两列等宽。
   * 这样三行里「第一个勾选项」和「第二个勾选项」的横向起点完全对齐（左右对齐的关键），
   * 同时给足宽度，`CheckBox` 内部的 `flexShrink` 不会再把"串行 / 并行"压成一个字。
   */
  optionCol: { flex: 1, minWidth: 0 },
  /** 开始 / 终止按钮行：居中 */
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  /** 胶囊按钮行（常见问题 / 日志 / 记录）：居中并允许换行 */
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  /** 与「新建歌单」同款胶囊：全圆角 + 内容宽度 + hairline 描边 */
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
