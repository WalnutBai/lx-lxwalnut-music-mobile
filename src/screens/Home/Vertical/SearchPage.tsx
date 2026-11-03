import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native'

import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { isOnlinePlatformVisible } from '@/core/onlineVisibility'
import searchMusicState from '@/store/search/music/state'
import searchState, { type SearchType } from '@/store/search/state'
import { addHistoryWord, clearHistoryList, getSearchHistory } from '@/core/search/search'
import { startMusicRecognition } from '@/core/musicRecognition'
import { getList as getHotSearchList } from '@/core/hotSearch'

import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import SonglistDetail from '@/screens/SonglistDetail'
import type { ListInfoItem } from '@/store/search/songlist/state'
import SearchList, { type ListType } from '@/screens/Home/Views/Search/List'
import PageTopBar from './PageTopBar'
import { SEARCH } from '@/theme/sectionMetrics'

import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

const S = {
  pagePaddingH: 12,
  searchBoxHeight: 40,
  searchBoxRadius: 20,
  headerGap: 4,
  typeRowPaddingV: 8,
  typeRowGap: 8,
  chipRadiusFull: SEARCH.chip.radius,
  chipPaddingH: SEARCH.chip.paddingH,
  chipFont: SEARCH.chip.font,
  chipGap: 4,
  chipH: 34,
  pillShellPad: 3,
  pillShellH: 34 + 6,
  curtainMaxH: SEARCH.curtain.maxHeight,
  curtainRadius: SEARCH.curtain.radius,
  boardRowH: SEARCH.board.rowHeight,
  boardColumnGap: SEARCH.board.columnGap,
  boardFont: SEARCH.board.textSize,
  boardRankFont: 12,
  boardRankWidth: SEARCH.board.rankWidth2,
  boardRankWidth3: SEARCH.board.rankWidth3,
  boardRankGap: SEARCH.board.rankGap,
  boardColumnRatio: SEARCH.board.columnWidthRatio,
  hotRowsPerColumn: SEARCH.board.rowsPerColumn,
  historyRowsPerColumn: 8,
  discoveryPaddingH: 4,
  boardBoxInset: 8,
  sectionTitleFont: SEARCH.historyHeader.titleFont,
  sectionActionFont: SEARCH.historyHeader.clearFont,
  boardBoxPadding: 8,
  boardBoxRadius: 12,
} as const

const RANK_COLOR = SEARCH.board.rankColor

const SEARCH_TYPES: SearchType[] = ['music', 'singer', 'songlist', 'album', 'mv']

type PlatformId = LX.OnlineSource | 'bilibili'

interface PlatformOption {
  id: PlatformId
  name: string
}

const PLATFORM_NAMES: Partial<Record<PlatformId, string>> = {
  tx: '企鹅',
  wy: '网易',
  kg: '酷狗',
  kw: '酷我',
  mg: '咪咕',
  bilibili: '哔哩',
}

const PLATFORMS_BY_TYPE: Record<SearchType, PlatformId[]> = {
  music: ['tx', 'wy', 'kg', 'kw', 'mg', 'bilibili'],
  songlist: ['tx', 'wy', 'kg', 'kw', 'mg'],
  singer: ['tx', 'wy', 'kg'],
  album: ['tx', 'wy', 'kg', 'mg'],
  mv: ['tx', 'wy', 'kg'],
}

const typesForPlatform = (platform: PlatformId): SearchType[] =>
  SEARCH_TYPES.filter((type) => PLATFORMS_BY_TYPE[type].includes(platform))

const runtimeSources = (): PlatformId[] =>
  searchMusicState.sources.filter((item) => item !== 'all') as PlatformId[]

const estimateTextWidth = (text = '', fontSize: number): number => {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    width += code > 0x2e80 ? fontSize : fontSize * 0.55
  }
  return width
}

interface WordColumnBoardProps {
  words: string[]
  rowsPerColumn: number
  hostWidth: number
  color: string
  onSelect: (word: string) => void
}

const WordColumnBoard = memo(
  ({ words, rowsPerColumn, hostWidth, color, onSelect }: WordColumnBoardProps) => {
    const showRank = true
    const rankWidth = words.length >= 100 ? S.boardRankWidth3 : S.boardRankWidth
    const leadWidth = rankWidth + S.boardRankGap
    const maxColumnWidth = hostWidth * S.boardColumnRatio

    const columns = useMemo(() => {
      const chunks: string[][] = []
      for (let index = 0; index < words.length; index += rowsPerColumn) {
        chunks.push(words.slice(index, index + rowsPerColumn))
      }
      return chunks
    }, [words, rowsPerColumn])

    const columnWidths = useMemo(
      () =>
        columns.map((group) => {
          let widest = 0
          for (const word of group) {
            const width = estimateTextWidth(word, S.boardFont)
            if (width > widest) widest = width
          }
          return Math.min(widest + leadWidth + 2, maxColumnWidth)
        }),
      [columns, leadWidth, maxColumnWidth]
    )

    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: S.boardColumnGap }}>
          {columns.map((group, columnIndex) => (
            <View key={`col_${columnIndex}`} style={{ width: columnWidths[columnIndex] }}>
              {group.map((word, rowIndex) => (
                <TouchableOpacity
                  key={`${columnIndex}_${word}`}
                  activeOpacity={0.7}
                  onPress={() => onSelect(word)}
                  style={[styles.boardRow, { height: S.boardRowH }]}
                >
                  {showRank ? (
                    <Text
                      size={S.boardRankFont}
                      color={RANK_COLOR}
                      numberOfLines={1}
                      style={[styles.boardRank, { width: rankWidth, marginRight: S.boardRankGap }]}
                    >
                      {String(columnIndex * rowsPerColumn + rowIndex + 1)}
                    </Text>
                  ) : null}
                  <Text size={S.boardFont} color={color} numberOfLines={1} style={styles.boardWord}>
                    {word}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    )
  }
)

interface ChipProps {
  label: string
  selected: boolean
  onPress: () => void
}

const Chip = memo(({ label, selected, onPress }: ChipProps) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <View
      style={[styles.chipClip, { backgroundColor: selected ? surface.elevated : 'transparent' }]}
    >
      <Pressable
        android_ripple={{ color: theme['c-primary-light-200-alpha-700'], borderless: false }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.chip,
          Platform.OS === 'android' ? null : { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <Text
          size={S.chipFont}
          color={selected ? theme['c-font'] : theme['c-font-label']}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  )
})

let hotCache: string[] = []

const SearchPage = memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const safeBottom = useBottomPlayerSafePadding()
  const { width: windowWidth } = useWindowDimensions()

  const listRef = useRef<ListType>(null)
  const inputRef = useRef<RNTextInput>(null)

  const [keyword, setKeyword] = useState('')
  const [type, setType] = useState<SearchType>('music')
  const [source, setSource] = useState<PlatformId>('tx')
  const [curtainOpen, setCurtainOpen] = useState(false)
  const [typeLabelW, setTypeLabelW] = useState(0)
  const [searchSeq, setSearchSeq] = useState(0)
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)

  const [hotWords, setHotWords] = useState<string[]>(hotCache)
  const [history, setHistory] = useState<string[]>([])

  const onlineVisibility = useSettingValue('online.platformVisibility')
  const availableSources = useMemo(() => {
    const runtime = runtimeSources().filter((id) => isOnlinePlatformVisible(id, 'search'))
    return (id: PlatformId) => runtime.includes(id)
  }, [onlineVisibility])

  const platformOptions: PlatformOption[] = useMemo(
    () =>
      PLATFORMS_BY_TYPE[type]
        .filter(availableSources)
        .map((id) => ({ id, name: PLATFORM_NAMES[id] ?? id })),
    [type, availableSources]
  )

  const typeOptions = useMemo(() => {
    const supported = typesForPlatform(source)
    return [type, ...supported.filter((item) => item !== type)].filter((item) =>
      supported.includes(item)
    )
  }, [source, type])

  const curtainWidth = useMemo(() => {
    const estimate = Math.max(
      ...SEARCH_TYPES.map((item) => estimateTextWidth(t(`search_type_${item}`), S.chipFont))
    )
    return (
      Math.ceil(typeLabelW > 0 ? typeLabelW : estimate) + S.chipPaddingH * 2 + S.pillShellPad * 2
    )
  }, [typeLabelW, t])

  useEffect(() => {
    const ids = PLATFORMS_BY_TYPE[type].filter(availableSources)
    if (!ids.length) return
    if (!ids.includes(source)) setSource(ids[0])
  }, [type, source, availableSources])

  const loadHot = useCallback((refresh = false) => {
    void getHotSearchList('all', refresh)
      .then((words) => {
        if (!words.length) return
        hotCache = words
        setHotWords(words)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadHot()
    void getSearchHistory().then((list) => setHistory([...list]))
  }, [loadHot])

  useEffect(() => {
    if (!keyword) return
    listRef.current?.loadList(keyword, source as unknown as LX.OnlineSource, type)
  }, [keyword, source, type, searchSeq])

  const handleSubmit = useCallback((text: string) => {
    const trimmed = text.trim()
    inputRef.current?.blur()
    setSelectedList(null)
    if (!trimmed) {
      setKeyword('')
      return
    }
    setKeyword(trimmed)
    setSearchSeq((seq) => seq + 1)
    void addHistoryWord(trimmed).then(() => {
      setHistory([...searchState.historyList])
    })
  }, [])

  const handlePickWord = useCallback((word: string) => {
    setCurtainOpen(false)
    setSelectedList(null)
    setKeyword(word)
    setSearchSeq((seq) => seq + 1)
    void addHistoryWord(word).then(() => {
      setHistory([...searchState.historyList])
    })
  }, [])

  const handleTypeChange = useCallback((next: SearchType) => {
    setCurtainOpen(false)
    setType(next)
    setSelectedList(null)
  }, [])

  const handleSourceChange = useCallback((next: PlatformId) => {
    setSource(next)
    const supported = typesForPlatform(next)
    setType((current) => (supported.includes(current) ? current : supported[0]))
    setSelectedList(null)
  }, [])

  const handleClearHistory = useCallback(() => {
    clearHistoryList()
    setHistory([])
  }, [])

  const handleClearInput = useCallback(() => {
    setKeyword('')
    setSelectedList(null)
    setCurtainOpen(false)
  }, [])

  const showDiscovery = keyword.length === 0
  const boardHostWidth =
    windowWidth -
    S.pagePaddingH * 2 -
    S.discoveryPaddingH * 2 -
    S.boardBoxInset * 2 -
    S.boardBoxPadding * 2

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <PageTopBar
          title={t('bottom_nav_search')}
          right={
            <TouchableOpacity
              style={styles.recognitionBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              onPress={() => void startMusicRecognition()}
            >
              <SvgIcon name="music-recognition" size={22} color={theme['c-font']} />
            </TouchableOpacity>
          }
        />
        <View style={styles.header}>
          <View
            style={styles.typeMeasure}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {SEARCH_TYPES.map((item) => (
              <Text
                key={item}
                size={S.chipFont}
                numberOfLines={1}
                onLayout={({ nativeEvent }) => {
                  const width = nativeEvent.layout.width
                  setTypeLabelW((prev) => (width > prev ? width : prev))
                }}
                onTextLayout={({ nativeEvent }) => {
                  const width = nativeEvent.lines[0]?.width ?? 0
                  setTypeLabelW((prev) => (width > prev ? width : prev))
                }}
              >
                {t(`search_type_${item}`)}
              </Text>
            ))}
          </View>

          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: surface.surface,
                borderColor: surface.border,
                borderWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            <Icon name="search-2" size={16} color={theme['c-font-label']} />
            <RNTextInput
              ref={inputRef}
              style={[styles.input, { color: theme['c-font'] }]}
              placeholder={`${t('bottom_nav_search')}${t('search_type_music')}、${t('search_type_singer')}、${t('search_type_songlist')}`}
              placeholderTextColor={theme['c-font-label']}
              value={keyword}
              returnKeyType="search"
              onChangeText={(text) => {
                setKeyword(text)
                if (!text) setSelectedList(null)
              }}
              onSubmitEditing={({ nativeEvent }) => handleSubmit(nativeEvent.text)}
            />
            {keyword ? (
              <TouchableOpacity
                onPress={handleClearInput}
                style={styles.clearBtn}
                activeOpacity={0.7}
              >
                <Icon name="close" size={16} color={theme['c-font-label']} />
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.typeRow}>
            <View>
              <View
                style={[
                  styles.pillShell,
                  {
                    backgroundColor: surface.surface,
                    borderColor: surface.border,
                    borderWidth: StyleSheet.hairlineWidth,
                  },
                  curtainOpen ? styles.pillShellHidden : null,
                ]}
              >
                <Chip
                  label={t(`search_type_${type}`)}
                  selected
                  onPress={() => setCurtainOpen((open) => !open)}
                />
              </View>

              {curtainOpen ? (
                <View
                  style={[
                    styles.curtain,
                    {
                      width: curtainWidth,
                      /*
                        ⚠️ 2026-11-03 用户截图（搜索类型下拉）：里面透出一块方形。
                        与云盘下拉同一个病根：
                          ① `c-surface-elevated` 是**半透明**，浮在胶囊上会把底下的圆角、
                             边缘透上来 → 看着像"胶囊里套了个方框"；
                          ② `elevation: 10` 按外轮廓投影，圆角被近似成多边形。
                        统一成语言下拉那种：**不透明弹层色 + hairline 描边 + 裁圆、无 elevation**。
                      */
                      backgroundColor: theme['c-popup-background'],
                      borderColor: surface.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  {typeOptions.map((item) => (
                    <Chip
                      key={item}
                      label={t(`search_type_${item}`)}
                      selected={item === type}
                      onPress={() => handleTypeChange(item)}
                    />
                  ))}
                </View>
              ) : null}
            </View>

            <View
              style={[
                styles.platformShell,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.pillScroll}
                contentContainerStyle={styles.pillRow}
              >
                {platformOptions.map((item) => (
                  <Chip
                    key={item.id}
                    label={item.name}
                    selected={item.id === source}
                    onPress={() => handleSourceChange(item.id)}
                  />
                ))}
              </ScrollView>
            </View>
          </View>
        </View>

        {showDiscovery ? (
          <ScrollView
            style={styles.content}
            contentContainerStyle={{ paddingBottom: safeBottom }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.sectionRow}>
              <Text size={S.sectionTitleFont} color={theme['c-font']} style={styles.sectionTitle}>
                {t('search_hot_search')}
              </Text>
              <TouchableOpacity activeOpacity={0.7} onPress={() => loadHot(true)}>
                <Text size={S.sectionActionFont} color={theme['c-font-label']}>
                  {t('search_hot_search_refresh')}
                </Text>
              </TouchableOpacity>
            </View>
            <View
              style={[
                styles.boardBox,
                {
                  // 与侧栏 / 我的 卡片同一个玻璃纱面
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                },
              ]}
            >
              {hotWords.length ? (
                <WordColumnBoard
                  words={hotWords}
                  rowsPerColumn={S.hotRowsPerColumn}
                  hostWidth={boardHostWidth}
                  color={theme['c-font']}
                  onSelect={handlePickWord}
                />
              ) : null}
            </View>

            {history.length ? (
              <>
                <View style={styles.sectionRow}>
                  <Text
                    size={S.sectionTitleFont}
                    color={theme['c-font']}
                    style={styles.sectionTitle}
                  >
                    {t('search_history_search')}
                  </Text>
                  <TouchableOpacity activeOpacity={0.7} onPress={handleClearHistory}>
                    <Text size={S.sectionActionFont} color={theme['c-font-label']}>
                      {t('search_history_clear')}
                    </Text>
                  </TouchableOpacity>
                </View>
                <View
                  style={[
                    styles.boardBox,
                    {
                      backgroundColor: theme['c-surface'],
                      borderColor: theme['c-surface-border'],
                    },
                  ]}
                >
                  <WordColumnBoard
                    words={history}
                    rowsPerColumn={S.historyRowsPerColumn}
                    hostWidth={boardHostWidth}
                    color={theme['c-font']}
                    onSelect={handlePickWord}
                  />
                </View>
              </>
            ) : null}
          </ScrollView>
        ) : (
          <View style={styles.content}>
            <SearchList
              ref={listRef}
              onSearch={handleSubmit}
              onOpenDetail={(item) => setSelectedList(item)}
            />
          </View>
        )}
      </View>

      {selectedList ? (
        <View style={[styles.detailOverlay]}>
          <SonglistDetail
            info={selectedList}
            onBack={() => setSelectedList(null)}
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: S.pagePaddingH,
  },
  typeMeasure: {
    height: 0,
    flexDirection: 'row',
    opacity: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 5,
    paddingRight: 12,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleText: {
    marginLeft: 14,
    fontWeight: '500',
  },
  recognitionBtn: {
    padding: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingHorizontal: 12,
    height: S.searchBoxHeight,
    borderRadius: S.searchBoxRadius,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minWidth: 0,
    marginLeft: 8,
    padding: 0,
    fontSize: 14,
  },
  clearBtn: {
    padding: 4,
  },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.typeRowGap,
    marginTop: S.headerGap,
    paddingVertical: S.typeRowPaddingV,
  },
  chipClip: {
    borderRadius: S.chipRadiusFull,
    overflow: 'hidden',
  },
  chip: {
    height: S.chipH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.chipPaddingH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  pillShell: {
    flexDirection: 'row',
    alignItems: 'center',
    height: S.pillShellH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.pillShellPad,
  },
  pillShellHidden: {
    opacity: 0,
  },
  platformShell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: S.pillShellH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.pillShellPad,
    overflow: 'hidden',
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.chipGap,
  },
  pillScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  curtain: {
    position: 'absolute',
    top: 0,
    left: 0,
    maxHeight: S.curtainMaxH,
    borderRadius: S.curtainRadius,
    padding: S.pillShellPad,
    gap: S.chipGap,
    alignItems: 'center',
    zIndex: 10,
    // 去掉 elevation（Android 会按多边形外轮廓投影，圆角里渗出方形暗斑），并裁圆
    overflow: 'hidden',
  },
  content: {
    flex: 1,
    marginTop: 6,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.discoveryPaddingH + S.boardBoxInset,
    marginTop: 4,
  },
  sectionTitle: {
    fontWeight: 'bold',
  },
  boardBox: {
    marginHorizontal: S.discoveryPaddingH + S.boardBoxInset,
    marginTop: 4,
    marginBottom: 8,
    padding: S.boardBoxPadding,
    borderRadius: S.boardBoxRadius,
    borderWidth: StyleSheet.hairlineWidth,
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  boardRank: {
    textAlign: 'right',
    fontWeight: '500',
  },
  boardWord: {
    flex: 1,
  },
  detailOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
  },
})

export default SearchPage
