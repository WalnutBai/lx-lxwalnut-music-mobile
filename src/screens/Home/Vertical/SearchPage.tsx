/**
 * 样式四「搜索」页 —— 按下游 `UnifiedOnlineSearchScreen.kt`（2155 行）1:1 复刻（2026-10-30 第二段）。
 *
 * 下游结构（行号全部实测，`Select-String` 口径）：
 * - 小顶栏「搜索」+ 右上麦克风（**无返回键、无副题**）        `:1486-1503`
 * - 搜索框                                                  `:1511-1521`
 * - 左「类型大胶囊（点了原地向下展开窗帘）」+ 右「平台横条」 `:1525-1605`
 * - 无词且五类结果全空 → 发现区：热门搜索看板 + 搜索历史看板  `:1610-1705`
 * - 否则按类型渲染结果区（歌曲/歌手/歌单/专辑/MV）           `:1712-1930`
 *
 * 与下游的三处刻意对齐（很容易做错的地方）：
 * 1. **类型不是 5 个等宽胶囊**，是一个胶囊 + 展开窗帘；窗帘只列**当前平台支持的**类型，选中项置顶（`:1562-1574`）。
 * 2. **平台没有「聚合」档**（下游 2026-10-20 已删除），平台表按类型能力矩阵重算（`:161-207`、`:433-461`）。
 * 3. **热搜/历史是「分列看板」**：每列 6/8 行、带序号、整块横向滑动；热搜每列恒定 6 行高、历史按实际行数
 *    （`:290-300`、`:326-408`）。
 *
 * 数据链路刻意复用既有件，不另造一套：
 * - 五类结果的取数与空态 → `Views/Search/List`（内部 MusicList / SonglistList / SearchResultList 各自虚拟化）
 * - 热搜池（400 取 18）→ `@/core/hotSearch`（本域上一轮已改成下游语义）
 * - 搜索历史 → `@/core/search/search`
 *
 * ⚠️ 本文件里的 `S` 常量块是**临时记账**：dp 常量按通则只该从 `theme/sectionMetrics.ts` 取，
 * 但那段（搜索页专属度量）还没有登记，我不越权写画布的文件。已把数字与下游行号列在下面，
 * 等 `@画布` 登记 `SEARCH` 段后整体替换成引用 —— 现在先让界面能跑起来。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native'

import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import searchMusicState from '@/store/search/music/state'
import searchState, { type SearchType } from '@/store/search/state'
import { addHistoryWord, clearHistoryList, getSearchHistory } from '@/core/search/search'
import { startMusicRecognition } from '@/core/musicRecognition'
import { getList as getHotSearchList } from '@/core/hotSearch'
import hotSearchState from '@/store/hotSearch/state'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import SonglistDetail from '@/screens/SonglistDetail'
import type { ListInfoItem } from '@/store/search/songlist/state'
import SearchList, { type ListType } from '@/screens/Home/Views/Search/List'
import DrawerMenuButton from './DrawerMenuButton'
import HorizontalRow from '@/components/section/HorizontalRow'
import { SEARCH } from '@/theme/sectionMetrics'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

/* ───────────────────────── 度量（临时记账，待 @画布 登记 sectionMetrics.SEARCH）───────────────────────── */

const S = {
  /** 页面水平内边距 12（下游 `:1506` `padding(horizontal = 12.dp)`） */
  pagePaddingH: 12,
  /**
   * 搜索框 40 高 / 圆角 20：**下游没有这两个声明**。
   * 下游走 `OnlineTextField`（`ui/online/OnlineTextField.kt:14-37`）→ Miuix `InputField`，
   * 尺寸是**库组件默认值**，项目代码里查不到 40/20 这两个数。按 @画布 的口径
   * （`sectionMetrics` 只登记能追到下游声明处的数）它们留在本文件，不进共享常量。
   */
  searchBoxHeight: 40,
  searchBoxRadius: 20,
  /** 搜索框与类型行之间的留白 4（下游 `:1509` Spacer(4.dp)） */
  headerGap: 4,
  /** 类型行上下留白 8、左右间距 8（下游 `:1528-1529`） */
  typeRowPaddingV: 8,
  typeRowGap: 8,
  /**
   * 胶囊：**圆角 / 内距 / 字号三项有下游出处**，高度没有。
   * 下游 `WalnutMiuixChip`（`WalnutMiuixSurfaces.kt:348-413`）只声明了
   * `clip(RoundedCornerShape(999.dp))`（`:378`）、`horizontalPadding = 14.dp`（`:393`）、
   * `verticalPadding = 8.dp`（`:394`）、`fontSize = 13.sp`（`:406`）+ 选中加粗（`:407`）；
   * **高度由 `Text` 行高 + 2×8dp 撑开，下游没有 34dp 这个数** —— `chipH` 是 RN 侧为了
   * `HorizontalRow.getItemLayout` 必须给固定行高而引入的常量，属固有偏差，不进 `sectionMetrics`。
   */
  chipRadiusFull: SEARCH.chip.radius,
  chipPaddingH: SEARCH.chip.paddingH,
  chipFont: SEARCH.chip.font,
  chipGap: 4,
  /** RN 侧固定行高（下游无此声明，见上；不进 `sectionMetrics`） */
  chipH: 34,
  /** 类型窗帘最大高 / 圆角：已登记 `SEARCH.curtain`（下游 `:1558-1560`） */
  curtainMaxH: SEARCH.curtain.maxHeight,
  curtainRadius: SEARCH.curtain.radius,
  /** 看板几何四项已登记进 `sectionMetrics.SEARCH.board`（@画布 17:49 复核通过），这里只做别名 */
  boardRowH: SEARCH.board.rowHeight,
  boardColumnGap: SEARCH.board.columnGap,
  boardFont: SEARCH.board.textSize,
  boardRankFont: 12,
  /** 序号列宽 18（<100 条）/ 24（≥100 条），序号与词之间 6 —— 同属 `SEARCH.board` */
  boardRankWidth: SEARCH.board.rankWidth2,
  boardRankWidth3: SEARCH.board.rankWidth3,
  boardRankGap: SEARCH.board.rankGap,
  /** 单列宽上限 = 宿主宽 × 0.6 */
  boardColumnRatio: SEARCH.board.columnWidthRatio,
  /** 每列行数：热搜用登记值 6；历史是下游 `:1697` 的调用参数 8，未进共享段 → 本页常量 */
  hotRowsPerColumn: SEARCH.board.rowsPerColumn,
  historyRowsPerColumn: 8,
  /** 发现区两端留白 4（下游 `:1616`、`:1666`） */
  discoveryPaddingH: 4,
  /** 区块标题 13 Bold、右侧动作 12：登记在 `SEARCH.historyHeader`（出处 `:1621-1631` / `:1671-1683`） */
  sectionTitleFont: SEARCH.historyHeader.titleFont,
  sectionActionFont: SEARCH.historyHeader.clearFont,
  /** 看板容器内边距 4、圆角 18（下游 `:1648-1650`） */
  boardBoxPadding: 4,
  boardBoxRadius: 18,
} as const

/** 序号色：已登记 `SEARCH.board.rankColor`（下游 `:295` 的 `0xFFE0524F`） */
const RANK_COLOR = SEARCH.board.rankColor

/* ───────────────────────── 搜索类型 / 平台能力矩阵 ───────────────────────── */

const SEARCH_TYPES: SearchType[] = ['music', 'singer', 'songlist', 'album', 'mv']

/**
 * `bilibili` 在运行时是真有的平台（`musicSdk` 里有、`searchMusicState.sources` 会包含它），
 * 但 `LX.OnlineSource` 这个类型至今没收录它。所以这里用局部放宽的类型，
 * 只在交给数据层的那一处做一次断言（见 `loadList` 调用点），**不改共享类型定义**。
 */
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
  qs: '汽水',
  bilibili: '哔哩',
}

/**
 * 类型 → 可用平台（下游 `:161-207` 的五张表逐条搬过来；`soda` ↔ 本仓 `qs`）：
 * 歌曲 7 家、歌单 6 家、歌手 3 家、专辑 5 家、MV 3 家。
 * ⚠️ `typesForPlatform()` 是这张表的**反表**，两边必须同时改，否则切平台时类型会被弹走（下游 `:159` 的原话）。
 */
const PLATFORMS_BY_TYPE: Record<SearchType, PlatformId[]> = {
  music: ['tx', 'wy', 'kg', 'kw', 'mg', 'qs', 'bilibili'],
  songlist: ['tx', 'wy', 'kg', 'kw', 'mg', 'qs'],
  singer: ['tx', 'wy', 'kg'],
  album: ['tx', 'wy', 'kg', 'mg', 'qs'],
  mv: ['tx', 'wy', 'kg'],
}

const typesForPlatform = (platform: PlatformId): SearchType[] =>
  SEARCH_TYPES.filter((type) => PLATFORMS_BY_TYPE[type].includes(platform))

/** 运行时可用的平台（`musicSdk` 里真有 `musicSearch` 的那些，`state.ts:43-46` 已算好） */
const runtimeSources = (): PlatformId[] =>
  searchMusicState.sources.filter((item) => item !== 'all') as PlatformId[]

/**
 * 平台胶囊的固定宽（下游 dp 值）。
 * ⚠️ `HorizontalRow` 只按 `itemWidth` 算 `getItemLayout` 的 offset，**不给每个单元做宽度约束**
 * （它把 `renderItem` 直接交给 FlatList，没有包一层定宽 View）。所以单元必须自己声明宽度：
 * 写成 `width: '100%'` 时，横向单元按内容测量 → 第一枚吃掉整行、其余被推到屏幕外，
 * 表现就是「搜索页只剩一个平台」（2026-10-30 用户实机截图）。本值必须与 `itemWidth` 同源。
 */
const PLATFORM_CHIP_W = 64

/* ───────────────────────── 字符宽估算 ───────────────────────── */

/**
 * 估算一段文字的显示宽度（dp）。**这是已知偏差**：下游用 `TextMeasurer` 量真值（`:345-355`），
 * RN 没有同步文本测量；`onLayout` 回填会闪一次，比宽度略偏更伤观感，因此按字符宽估算。
 * 口径：中日韩全角 ≈ 1em；其余 ≈ 0.55em。误差通常在 1~2 个字符宽以内。
 */
const estimateTextWidth = (text = '', fontSize: number): number => {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    width += code > 0x2e80 ? fontSize : fontSize * 0.55
  }
  return width
}

/* ───────────────────────── 词语看板（热搜 / 历史）───────────────────────── */

interface WordColumnBoardProps {
  words: string[]
  rowsPerColumn: number
  hostWidth: number
  color: string
  onSelect: (word: string) => void
}

/**
 * 下游 `WordColumnBoard`（`:326-408`）的等价物：竖排分列、每列固定行数、超出换列、整块横向滑动。
 *
 * 为什么这里用 `ScrollView + map` 而不是画布禁令里的 `HorizontalRow`：
 * **下游这一块本身就是 `Row(horizontalScroll(...))`（`:360-366`），不是 `LazyRow`**。
 * 1:1 的对象是它，而格子只是一行 `Text`（无图、无高成本单元，总数 ≤ 40）。
 * 这条已在群里向 @画布 报备。
 */
const WordColumnBoard = memo(
  ({ words, rowsPerColumn, hostWidth, color, onSelect }: WordColumnBoardProps) => {
    const showRank = true
    const rankWidth = words.length >= 100 ? S.boardRankWidth3 : S.boardRankWidth
    const leadWidth = rankWidth + S.boardRankGap // 无论有没有序号都留同宽行首，保证两块的文字起始位对齐（`:341-343`）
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
                  /* key 带上列号：同一个词理论上被两处去重过，但一旦数据层有脏值，
                   纯 `key={word}` 会在同一块里出现重复 key，React 只给一条易忽略的
                   warning，而首屏会塌一格 —— 和 @首页 骨架撞到的是同一类问题。 */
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

/* ───────────────────────── 页面 ───────────────────────── */

/** 热搜会话级缓存：反复进出搜索页不丢、不闪空（下游是 SharedPreferences 首帧同步读） */
let hotCache: string[] = []

const SearchPage = memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const isQishuiEnabled = useSettingValue('debug.enableQishui')
  const safeBottom = useBottomPlayerSafePadding()
  // Dock 折叠：只接发现区这个纵向 ScrollView。
  // 不接的两处会变成错误行为而不是取舍：横向看板不是折叠信号；类型胶囊菜单是 340dp 限高内嵌滚动，滑两行就会折。
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除
  const { width: windowWidth } = useWindowDimensions()

  const listRef = useRef<ListType>(null)
  const inputRef = useRef<RNTextInput>(null)

  const [keyword, setKeyword] = useState('')
  const [type, setType] = useState<SearchType>('music')
  const [source, setSource] = useState<PlatformId>('tx')
  const [curtainOpen, setCurtainOpen] = useState(false)
  const [searchSeq, setSearchSeq] = useState(0)
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)

  const [hotWords, setHotWords] = useState<string[]>(hotCache)
  const [history, setHistory] = useState<string[]>([])

  const availableSources = useMemo(() => {
    const runtime = runtimeSources()
    return (id: PlatformId) => runtime.includes(id) && (id !== 'qs' || isQishuiEnabled)
  }, [isQishuiEnabled])

  /** 当前类型下实际可点的平台（能力矩阵 ∩ 运行时可用） */
  const platformOptions: PlatformOption[] = useMemo(
    () =>
      PLATFORMS_BY_TYPE[type]
        .filter(availableSources)
        .map((id) => ({ id, name: PLATFORM_NAMES[id] ?? id })),
    [type, availableSources]
  )

  const typeOptions = useMemo(() => {
    const supported = typesForPlatform(source)
    // 选中项置顶（下游 `:1563-1566`）
    return [type, ...supported.filter((item) => item !== type)].filter((item) =>
      supported.includes(item)
    )
  }, [source, type])

  /* 平台归位：切类型后当前平台不在新表里 → 落到该类型首个可用平台（下游 `:687-691`） */
  useEffect(() => {
    const ids = PLATFORMS_BY_TYPE[type].filter(availableSources)
    if (!ids.length) return
    if (!ids.includes(source)) setSource(ids[0])
  }, [type, source, availableSources])

  /* 热搜：进页面读池 → 洗 18（`core/hotSearch` 已是下游语义：池 <40 才回源） */
  const loadHot = useCallback((refresh = false) => {
    void getHotSearchList('all', refresh)
      .then((words) => {
        if (!words.length) return
        hotCache = words
        setHotWords(words)
      })
      .catch(() => {
        /* 失败保住建有内容：这里不 setState 就是在做这件事 */
      })
  }, [])

  useEffect(() => {
    loadHot()
    void getSearchHistory().then((list) => setHistory([...list]))
  }, [loadHot])

  /** 触发一次搜索：关键词/平台/类型任一变化都要重搜（下游 `:844-876`） */
  /* 真正的取数：等 SearchList 挂载后由 effect 下发，避免 ref 还没指向新实例 */
  useEffect(() => {
    if (!keyword) return
    // `bilibili` 运行时受支持但 `LX.OnlineSource` 类型尚未收录，只在这一处断言，不改共享类型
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
    // 平台是横排不动产：切到不支持当前类型的平台时，类型归位（下游 `:844-856`）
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
    windowWidth - S.pagePaddingH * 2 - S.discoveryPaddingH * 2 - S.boardBoxPadding * 2

  const renderChip = useCallback(
    (label: string, selected: boolean, onPress: () => void) => (
      <TouchableOpacity
        key={label}
        activeOpacity={0.75}
        onPress={onPress}
        style={[
          styles.chip,
          {
            backgroundColor: selected
              ? theme['c-primary-light-700-alpha-500']
              : theme['c-content-background'],
            borderColor: selected ? 'transparent' : theme['c-border-background'],
          },
        ]}
      >
        <Text
          size={S.chipFont}
          color={selected ? theme['c-primary-font-active'] : theme['c-font-label']}
          numberOfLines={1}
        >
          {label}
        </Text>
      </TouchableOpacity>
    ),
    [theme]
  )

  /** 平台横条：数量随类型能力矩阵变 → 按画布的判定必须走 `HorizontalRow`（固定卡宽） */
  const renderPlatformChip = useCallback(
    ({ item }: { item: PlatformOption }) => {
      const selected = item.id === source
      return (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => handleSourceChange(item.id)}
          style={[
            styles.chip,
            styles.platformChip,
            {
              width: PLATFORM_CHIP_W,
              backgroundColor: selected
                ? theme['c-primary-light-700-alpha-500']
                : theme['c-content-background'],
              borderColor: selected ? 'transparent' : theme['c-border-background'],
            },
          ]}
        >
          <Text
            size={S.chipFont}
            color={selected ? theme['c-primary-font-active'] : theme['c-font-label']}
            numberOfLines={1}
          >
            {item.name}
          </Text>
        </TouchableOpacity>
      )
    },
    [handleSourceChange, source, theme]
  )

  const platformKeyExtractor = useCallback((item: PlatformOption) => item.id, [])

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: statusBarHeight }]}>
          {/* 标题行：只有标题 + 麦克风（下游没有副题、没有返回键 `:1486-1503`） */}
          <View style={styles.titleRow}>
            {/* 左「汉堡 + 标题」：汉堡是 `DrawerMenuButton`，只在有抽屉的壳（样式三）里出现，
                样式四双 Dock 壳与横屏它自己返回 null，本行排版不变 */}
            <View style={styles.titleLeft}>
              <DrawerMenuButton />
              <Text size={22} color={theme['c-font']}>
                {t('bottom_nav_search')}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.recognitionBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              onPress={() => void startMusicRecognition()}
            >
              <SvgIcon name="music-recognition" size={22} color={theme['c-font']} />
            </TouchableOpacity>
          </View>

          {/* 搜索框。placeholder 前导词也走 i18n：原先写死简体「搜索」，
              繁中下会变成「搜索歌曲、歌手、歌單」混排（2026-10-30 自查发现） */}
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: theme['c-content-background'],
                borderColor: theme['c-border-background'],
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
                // 清空输入框 = 回到发现区（下游 `:1513-1518`）；改词未回车时刻意保留旧结果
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

          {/* 类型 + 平台：左类型大胶囊、右平台横条（下游 `:1525-1605`） */}
          <View style={styles.typeRow}>
            <View>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setCurtainOpen((open) => !open)}
                style={[
                  styles.chip,
                  styles.typePill,
                  {
                    backgroundColor: theme['c-primary-light-700-alpha-500'],
                    borderColor: 'transparent',
                  },
                ]}
              >
                <Text size={S.chipFont} color={theme['c-primary-font-active']} numberOfLines={1}>
                  {t(`search_type_${type}`)}
                </Text>
              </TouchableOpacity>

              {/* 类型窗帘：只列当前平台支持的类型、选中置顶（下游 `:1544-1578`） */}
              {curtainOpen ? (
                <View
                  style={[
                    styles.curtain,
                    {
                      backgroundColor: theme['c-content-background'],
                      borderColor: theme['c-border-background'],
                    },
                  ]}
                >
                  <ScrollView
                    style={{ maxHeight: S.curtainMaxH }}
                    showsVerticalScrollIndicator={false}
                  >
                    {typeOptions.map((item) =>
                      renderChip(t(`search_type_${item}`), item === type, () =>
                        handleTypeChange(item)
                      )
                    )}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            <View style={styles.platformWrap}>
              <HorizontalRow<PlatformOption>
                data={platformOptions}
                renderItem={renderPlatformChip}
                itemWidth={PLATFORM_CHIP_W}
                itemHeight={S.chipH}
                gap={S.chipGap}
                contentPaddingHorizontal={0}
                keyExtractor={platformKeyExtractor}
              />
            </View>
          </View>
        </View>

        {/* 发现区 / 结果区 */}
        {showDiscovery ? (
          <ScrollView
            style={styles.content}
            contentContainerStyle={{ paddingBottom: safeBottom }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
          >
            {/* 热门搜索：标题 + 刷新（下游 `:1613-1633`） */}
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
                  backgroundColor: theme['c-content-background'],
                  borderColor: theme['c-border-background'],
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

            {/* 搜索历史：为空时整块不渲染（下游 `:1662`） */}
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
                  {/* 12sp 文字「清空」（下游 `:1676-1683`）；key `search_history_clear` 由 @设置
                      在 `lang/zh-cn.json:327` / `zh-tw.json:327` 补齐，已对齐下游文案。 */}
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
                      backgroundColor: theme['c-content-background'],
                      borderColor: theme['c-border-background'],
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

      {/* 歌单详情覆盖层（搜索结果里点歌单 → 本页内铺开，返回收起） */}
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  // 左「汉堡 + 标题」：汉堡在样式四/横屏不渲染，此时本行与改动前逐像素一致
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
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
  chip: {
    height: S.chipH,
    borderRadius: S.chipRadiusFull,
    borderWidth: 1,
    paddingHorizontal: S.chipPaddingH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  typePill: {
    minWidth: 76,
  },
  platformChip: {
    paddingHorizontal: 0,
  },
  platformWrap: {
    flex: 1,
    minWidth: 0,
    height: S.chipH,
  },
  /* 类型窗帘：绝对定位压在类型行下方，圆角 18、最大高 340（下游 `:1544-1576`） */
  curtain: {
    position: 'absolute',
    top: S.chipH + 4,
    left: 0,
    minWidth: 128,
    borderRadius: S.curtainRadius,
    borderWidth: 1,
    padding: 6,
    gap: S.chipGap,
    zIndex: 10,
    elevation: 10,
  },
  content: {
    flex: 1,
    marginTop: 6,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.discoveryPaddingH,
    marginTop: 4,
  },
  sectionTitle: {
    fontWeight: 'bold',
  },
  boardBox: {
    marginHorizontal: S.discoveryPaddingH,
    marginTop: 4,
    marginBottom: 8,
    padding: S.boardBoxPadding,
    borderRadius: S.boardBoxRadius,
    borderWidth: 1,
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
