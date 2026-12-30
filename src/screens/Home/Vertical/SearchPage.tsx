import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Modal,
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
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { useSettingValue } from '@/store/setting/hook'
import { isOnlinePlatformVisible } from '@/core/onlineVisibility'
import searchMusicState from '@/store/search/music/state'
import searchState, { type SearchType } from '@/store/search/state'
import {
  addHistoryWord,
  clearHistoryList,
  getSearchHistory,
  removeHistoryWord,
} from '@/core/search/search'
import { startMusicRecognition } from '@/core/musicRecognition'
import { getList as getHotSearchList } from '@/core/hotSearch'
import { AM_STOREFRONTS, getAmStorefront } from '@/core/amBuiltin'
import { updateSetting } from '@/core/common'

import { createStyle, toast } from '@/utils/tools'
import { setSpText } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import SonglistDetail from '@/screens/SonglistDetail'
import type { ListInfoItem } from '@/store/search/songlist/state'
import SearchList, { type ListType } from '@/screens/Home/Views/Search/List'
import SearchTip, { type SearchTipType } from './SearchTip'
import PageTopBar from './PageTopBar'
import SlideInFromRight from '@/components/common/SlideInFromRight'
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

type PlatformId = LX.OnlineSource | 'bilibili' | 'qs' | 'joox' | 'am'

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
  qs: '汽水',
  joox: 'JOOX',
  am: 'Apple',
  bilibili: '哔哩',
}

/**
 * Type -> available platforms. The **only** source of truth is what
 * `src/utils/musicSdk/<platform>/` actually exports, not the reference table kept elsewhere.
 *
 * 2026-11-05 the user reported "Migu shows up under albums, and Migu cannot search albums at
 * all". That reference table lists Migu there because its own backend implements
 * `miguSearchAlbums`, which **this repo does not have**:
 * - `mg/musicSearch.js` exports `search` only (no `searchSinger/searchAlbum/searchMv`)
 * - `kw/musicSearch.js` also exports `search` only, and `bilibili` likewise has just `search`
 * - songlists go through another module, `musicSdk[platform].songList.search`
 *   (`core/search/songlist.ts:68`); `songList.js` ships tx/wy/kg/kw/mg and no bilibili
 * Current state (re-check before editing with
 * `grep -n "export" src/utils/musicSdk/<platform>/musicSearch.js`):
 * 6 platforms for songs, 5 for songlists, 3 for singer/album/MV (tx/wy/kg).
 *
 * `typesForPlatform()` is the inverse table of this one and must always stay in sync, so editing
 * here also edits which type a platform lands on after switching source.
 */
const PLATFORMS_BY_TYPE: Record<SearchType, PlatformId[]> = {
  music: ['tx', 'wy', 'kg', 'kw', 'mg', 'qs', 'joox', 'am', 'bilibili'],
  songlist: ['tx', 'wy', 'kg', 'kw', 'mg'],
  singer: ['tx', 'wy', 'kg'],
  album: ['tx', 'wy', 'kg'],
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

const chipTextWidth = (text: string, em: number): number => {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    width += code > 0x2e80 ? em : em * 0.62
  }
  return Math.ceil(width) + 1
}

interface WordColumnBoardProps {
  words: string[]
  rowsPerColumn: number
  hostWidth: number
  color: string
  onSelect: (word: string) => void
  onLongPress?: (word: string) => void
}

const WordColumnBoard = memo(
  ({ words, rowsPerColumn, hostWidth, color, onSelect, onLongPress }: WordColumnBoardProps) => {
    const showRank = true
    const rankWidth = words.length >= 100 ? S.boardRankWidth3 : S.boardRankWidth
    const leadWidth = rankWidth + S.boardRankGap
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
          return widest + leadWidth + 2
        }),
      [columns, leadWidth]
    )

    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: S.boardColumnGap }}>
          {columns.map((group, columnIndex) => (
            <View key={`col_${columnIndex}`} style={{ minWidth: columnWidths[columnIndex] }}>
              {group.map((word, rowIndex) => (
                <TouchableOpacity
                  key={`${columnIndex}_${word}`}
                  activeOpacity={0.7}
                  onPress={() => onSelect(word)}
                  onLongPress={onLongPress ? () => onLongPress(word) : undefined}
                  style={[styles.boardRow, { minHeight: S.boardRowH }]}
                >
                  {showRank ? (
                    <Text
                      size={S.boardRankFont}
                      color={RANK_COLOR}
                      style={[styles.boardRank, { width: rankWidth, marginRight: S.boardRankGap }]}
                    >
                      {String(columnIndex * rowsPerColumn + rowIndex + 1)}
                    </Text>
                  ) : null}
                  <Text size={S.boardFont} color={color} style={styles.boardWord}>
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
  onLongPress?: () => void
}

const Chip = memo(({ label, selected, onPress, onLongPress }: ChipProps) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <View
      style={[styles.chipClip, { backgroundColor: selected ? surface.elevated : 'transparent' }]}
    >
      <Pressable
        android_ripple={{ color: theme['c-primary-light-200-alpha-700'], borderless: false }}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={({ pressed }) => [
          styles.chip,
          Platform.OS === 'android' ? null : { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <Text size={S.chipFont} color={selected ? theme['c-font'] : theme['c-font-label']}>
          {label}
        </Text>
      </Pressable>
    </View>
  )
})

const SEARCH_DEBOUNCE_MS = 300

let hotCache: string[] = []

const SearchPage = memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const safeBottom = useBottomPlayerSafePadding()
  const { width: windowWidth } = useWindowDimensions()

  const listRef = useRef<ListType>(null)
  const inputRef = useRef<RNTextInput>(null)
  const tipRef = useRef<SearchTipType>(null)
  const keywordRef = useRef('')
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [keyword, setKeyword] = useState('')
  const [type, setType] = useState<SearchType>('music')
  const [source, setSource] = useState<PlatformId>('tx')
  const [curtainOpen, setCurtainOpen] = useState(false)
  const [searchSeq, setSearchSeq] = useState(0)
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)
  const [tipTop, setTipTop] = useState(0)
  const [amStorefrontVisible, setAmStorefrontVisible] = useState(false)

  const [hotWords, setHotWords] = useState<string[]>(hotCache)
  const [hotLoading, setHotLoading] = useState(false)
  const [hotError, setHotError] = useState(false)
  const [history, setHistory] = useState<string[]>([])

  const onlineVisibility = useSettingValue('online.platformVisibility')
  const isShowHotSearch = useSettingValue('search.isShowHotSearch')
  const isShowHistorySearch = useSettingValue('search.isShowHistorySearch')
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

  const chipEm = setSpText(S.chipFont)

  const chipW = useCallback(
    (label: string) => chipTextWidth(label, chipEm) + S.chipPaddingH * 2 + 2,
    [chipEm]
  )

  const pillWidth = useMemo(
    () => chipW(t(`search_type_${type}`)) + S.pillShellPad * 2 + 2,
    [chipW, t, type]
  )

  const curtainWidth = useMemo(
    () =>
      Math.max(...SEARCH_TYPES.map((item) => chipW(t(`search_type_${item}`)))) +
      S.pillShellPad * 2 +
      2,
    [chipW, t]
  )

  useEffect(() => {
    const ids = PLATFORMS_BY_TYPE[type].filter(availableSources)
    if (!ids.length) return
    if (!ids.includes(source)) setSource(ids[0])
  }, [type, source, availableSources])

  const loadHot = useCallback((refresh = false) => {
    setHotLoading(true)
    setHotError(false)
    void getHotSearchList('all', refresh)
      .then((words) => {
        if (!words.length) {
          setHotError(true)
          return
        }
        hotCache = words
        setHotWords(words)
      })
      .catch(() => {
        setHotError(true)
      })
      .finally(() => {
        setHotLoading(false)
      })
  }, [])

  useEffect(() => {
    void getSearchHistory().then((list) => setHistory([...list]))
  }, [])

  useEffect(() => {
    if (!isShowHotSearch) return
    loadHot()
  }, [loadHot, isShowHotSearch])

  const cancelPendingSearch = useCallback(() => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current)
      searchTimerRef.current = null
    }
  }, [])

  const runSearch = useCallback(
    (text: string) => {
      if (!text) return
      listRef.current?.loadList(text, source as unknown as LX.OnlineSource, type)
    },
    [source, type]
  )

  const scheduleSearch = useCallback(() => {
    cancelPendingSearch()
    searchTimerRef.current = setTimeout(() => {
      searchTimerRef.current = null
      runSearch(keywordRef.current)
    }, SEARCH_DEBOUNCE_MS)
  }, [cancelPendingSearch, runSearch])

  const handleAmLongPress = useCallback(() => {
    setAmStorefrontVisible(true)
  }, [])

  const selectAmStorefront = useCallback(
    (id: string) => {
      updateSetting({ 'common.amStorefront': id })
      setAmStorefrontVisible(false)
      const label = AM_STOREFRONTS.find((item) => item.id === id)?.label ?? id
      toast(`Apple Music 搜索地区：${label}`)
      if (source === 'am' && keywordRef.current) runSearch(keywordRef.current)
    },
    [runSearch, source]
  )

  useEffect(() => cancelPendingSearch, [cancelPendingSearch])

  useEffect(() => {
    runSearch(keywordRef.current)
  }, [runSearch, searchSeq])

  const handleSubmit = useCallback(
    (text: string) => {
      const trimmed = text.trim()
      cancelPendingSearch()
      tipRef.current?.hide()
      inputRef.current?.blur()
      setSelectedList(null)
      keywordRef.current = trimmed
      if (!trimmed) {
        setKeyword('')
        return
      }
      setKeyword(trimmed)
      setSearchSeq((seq) => seq + 1)
      void addHistoryWord(trimmed).then(() => {
        setHistory([...searchState.historyList])
      })
    },
    [cancelPendingSearch]
  )

  const handlePickWord = useCallback(
    (word: string) => {
      cancelPendingSearch()
      tipRef.current?.hide()
      setCurtainOpen(false)
      setSelectedList(null)
      keywordRef.current = word
      setKeyword(word)
      setSearchSeq((seq) => seq + 1)
      void addHistoryWord(word).then(() => {
        setHistory([...searchState.historyList])
      })
    },
    [cancelPendingSearch]
  )

  const handlePickTip = useCallback(
    (word: string) => {
      inputRef.current?.blur()
      handlePickWord(word)
    },
    [handlePickWord]
  )

  const handleTypeChange = useCallback(
    (next: SearchType) => {
      cancelPendingSearch()
      tipRef.current?.hide()
      setCurtainOpen(false)
      setType(next)
      setSelectedList(null)
    },
    [cancelPendingSearch]
  )

  const handleSourceChange = useCallback(
    (next: PlatformId) => {
      cancelPendingSearch()
      setSource(next)
      const supported = typesForPlatform(next)
      setType((current) => (supported.includes(current) ? current : supported[0]))
      setSelectedList(null)
    },
    [cancelPendingSearch]
  )

  const handleClearHistory = useCallback(() => {
    clearHistoryList()
    setHistory([])
  }, [])

  const handleRemoveHistoryWord = useCallback((word: string) => {
    const index = searchState.historyList.indexOf(word)
    if (index < 0) return
    removeHistoryWord(index)
    setHistory([...searchState.historyList])
  }, [])

  const handleClearInput = useCallback(() => {
    cancelPendingSearch()
    tipRef.current?.hide()
    keywordRef.current = ''
    setKeyword('')
    setSelectedList(null)
    setCurtainOpen(false)
  }, [cancelPendingSearch])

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
        <View
          style={styles.header}
          onLayout={(e) => setTipTop(e.nativeEvent.layout.y + 12 + S.searchBoxHeight)}
        >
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
              style={[
                styles.input,
                { color: theme['c-font'] },
                customFontFamily ? { fontFamily: customFontFamily } : null,
              ]}
              placeholder={`${t('bottom_nav_search')}${t('search_type_music')}、${t('search_type_singer')}、${t('search_type_songlist')}`}
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
              value={keyword}
              returnKeyType="search"
              onChangeText={(text) => {
                keywordRef.current = text
                setKeyword(text)
                if (!text) {
                  cancelPendingSearch()
                  tipRef.current?.hide()
                  setSelectedList(null)
                  return
                }
                tipRef.current?.search(text)
                scheduleSearch()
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
                    minWidth: pillWidth,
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
                      backgroundColor: theme['c-card'],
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
                    onLongPress={item.id === 'am' ? handleAmLongPress : undefined}
                  />
                ))}
              </ScrollView>
            </View>
          </View>
        </View>

        <View style={styles.contentHost}>
          {showDiscovery ? (
            <ScrollView
              style={styles.content}
            contentContainerStyle={{ paddingBottom: safeBottom }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
          >
            {isShowHotSearch ? (
              <>
                <View style={styles.sectionRow}>
                  <Text
                    size={S.sectionTitleFont}
                    color={theme['c-font']}
                    style={styles.sectionTitle}
                  >
                    {t('search_hot_search')}
                  </Text>
                  <TouchableOpacity activeOpacity={0.7} onPress={() => loadHot(true)}>
                    <Text size={S.sectionActionFont} color={theme['c-font-label']}>
                      {t('search_hot_search_refresh')}
                    </Text>
                  </TouchableOpacity>
                </View>
                {hotWords.length || hotLoading || hotError ? (
                  <View
                    style={[
                      styles.boardBox,
                      {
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
                    ) : hotLoading ? (
                      <Text
                        size={S.sectionActionFont}
                        color={theme['c-font-label']}
                        style={styles.boardState}
                      >
                        {t('list_loading')}
                      </Text>
                    ) : (
                      <TouchableOpacity activeOpacity={0.7} onPress={() => loadHot(true)}>
                        <Text
                          size={S.sectionActionFont}
                          color={theme['c-font-label']}
                          style={styles.boardState}
                        >
                          {t('list_error')}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}
              </>
            ) : null}

            {isShowHistorySearch && history.length ? (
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
                      backgroundColor: surface.surface,
                      borderColor: surface.border,
                    },
                  ]}
                >
                  <WordColumnBoard
                    words={history}
                    rowsPerColumn={S.historyRowsPerColumn}
                    hostWidth={boardHostWidth}
                    color={theme['c-font']}
                    onSelect={handlePickWord}
                    onLongPress={handleRemoveHistoryWord}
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
        <View style={[styles.tipHost, { top: tipTop + 4 }]} pointerEvents="box-none">
          <SearchTip ref={tipRef} source={source} onSearch={handlePickTip} inset={S.pagePaddingH} />
        </View>
      </View>

      {selectedList ? (
        <SlideInFromRight onClosed={() => setSelectedList(null)}>
          {(close) => (
            /*
              ⚠️ 2026-11-05 user requirement: playlists found by search only offer the
              collect entry on QQ / NetEase; every other platform shows no collect button.
              Passing `showSubscribe` makes the left "collect playlist" action target the
              platform subscription (no longer a local collect), and
              `SonglistDetail.showSubscribeButton` (true only for wy / tx) decides whether
              it renders. On other platforms (kugou / kuwo / migu / bilibili) both the
              left and right collect buttons are absent.
            */
            <SonglistDetail
              info={selectedList}
              onBack={close}
              initialScrollToInfo={null}
              showSubscribe
            />
          )}
        </SlideInFromRight>
      ) : null}

      <Modal
        visible={amStorefrontVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAmStorefrontVisible(false)}
      >
        <Pressable style={styles.amModalBackdrop} onPress={() => setAmStorefrontVisible(false)}>
          <Pressable
            style={[
              styles.amModalCard,
              { backgroundColor: surface.surface, borderColor: surface.border },
            ]}
            onPress={() => {}}
          >
            <Text size={16} style={styles.amModalTitle}>
              Apple Music 搜索地区
            </Text>
            <ScrollView style={styles.amModalList}>
              {AM_STOREFRONTS.map((item) => {
                const active = item.id === getAmStorefront()
                return (
                  <TouchableOpacity
                    key={item.id}
                    activeOpacity={0.7}
                    style={[
                      styles.amModalRow,
                      active ? { backgroundColor: surface.elevated } : null,
                    ]}
                    onPress={() => selectAmStorefront(item.id)}
                  >
                    <Text color={active ? theme['c-primary'] : theme['c-font']}>
                      {item.label}（{item.id.toUpperCase()}）
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: S.pagePaddingH,
    zIndex: 1,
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
    zIndex: 1,
  },
  chipClip: {
    borderRadius: S.chipRadiusFull,
    overflow: 'hidden',
  },
  chip: {
    minHeight: S.chipH,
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

    justifyContent: 'center',
    minHeight: S.pillShellH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.pillShellPad,

    overflow: 'hidden',
  },
  pillShellHidden: {
    opacity: 0,
  },
  platformShell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: S.pillShellH,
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
    elevation: 4,
    overflow: 'hidden',
  },
  contentHost: {
    flex: 1,
    marginTop: 6,
  },
  tipHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  content: {
    flex: 1,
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
  boardState: {
    paddingVertical: 12,
    textAlign: 'center',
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
    flexShrink: 0,
  },
  detailOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
  },
  amModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  amModalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  amModalTitle: {
    fontWeight: 'bold',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 8,
  },
  amModalList: {
    maxHeight: 420,
  },
  amModalRow: {
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
})

export default SearchPage
