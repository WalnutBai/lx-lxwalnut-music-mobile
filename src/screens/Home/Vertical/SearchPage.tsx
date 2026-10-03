/**
 * 样式四「搜索」页（2026-10-03，仅样式四生效，其它样式仍走原 nav_search 搜索页）
 *
 * 按用户定义的结构（对齐参考截图）：
 * - 顶部大标题「搜索」+ 副题（搜索类型串联）
 * - 圆角搜索框（放大镜图标 + 清除按钮，回车触发搜索）
 * - 搜索类型：固定式 5 个（歌曲/歌手/歌单/专辑/MV，比原页面同款 5 类，等宽平铺胶囊组）
 * - 平台胶囊：非固定、独立按钮，横向滑动切换。聚合固定第一位 + 7 平台
 *   （企鹅/网易/酷狗/酷我/咪咕/汽水/哔哩哔哩），汽水受调试开关门控
 * - 结果区整体复用原搜索页的 List 组件（同一数据链路：MusicList/SonglistList/SearchResultList/BlankView）
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput as RNTextInput, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import searchMusicState from '@/store/search/music/state'
import type { Source as MusicSource } from '@/store/search/music/state'
import type { Source as SongListSource } from '@/store/search/songlist/state'
import type { SearchType } from '@/store/search/state'
import { addHistoryWord, setSearchText } from '@/core/search/search'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import SonglistDetail from '@/screens/SonglistDetail'
import type { ListInfoItem } from '@/store/search/songlist/state'
import SearchList, { type ListType } from '@/screens/Home/Views/Search/List'
import { startMusicRecognition } from '@/core/musicRecognition'

/** 搜索类型固定顺序（用户 2026-10-03 口径：歌曲、歌手、歌单，外加专辑、MV） */
const SEARCH_TYPES: SearchType[] = ['music', 'singer', 'songlist', 'album', 'mv']

/** 平台胶囊（聚合固定第一位 + 7 平台，非固定式、横向滑动） */
const SEARCH_SOURCES = [
  { id: 'all', name: '聚合' },
  { id: 'tx', name: '企鹅' },
  { id: 'wy', name: '网易' },
  { id: 'kg', name: '酷狗' },
  { id: 'kw', name: '酷我' },
  { id: 'mg', name: '咪咕' },
  { id: 'qs', name: '汽水' },
  { id: 'bilibili', name: '哔哩哔哩' },
] as const

type PageSource = (typeof SEARCH_SOURCES)[number]['id']

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const isQishuiEnabled = useSettingValue('debug.enableQishui')
  const listRef = useRef<ListType>(null)
  const inputRef = useRef<RNTextInput>(null)
  const [keyword, setKeyword] = useState('')
  const [type, setType] = useState<SearchType>('music')
  const [source, setSource] = useState<PageSource>('all')
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)

  // 平台清单按运行时可用源过滤（汽水受调试开关门控，与原搜索页同口径）
  const availableSources = SEARCH_SOURCES.filter(
    (s) =>
      s.id === 'all' ||
      (searchMusicState.sources.includes(s.id as MusicSource | SongListSource) &&
        (s.id !== 'qs' || isQishuiEnabled))
  )

  // 首次挂载：无关键词 → 展示热搜/搜索历史（BlankView 需显式 show 才可见，旧搜索页同款行为）
  useEffect(() => {
    loadResults('', source, type)
    // 仅挂载时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // bilibili 运行时已支持但 LX.OnlineSource 类型尚未收录，这里统一断言（List/musicSdk 内部均按 string 分发）
  const loadResults = useCallback((text: string, src: PageSource, searchType: SearchType) => {
    listRef.current?.loadList(text, src as unknown as MusicSource, searchType)
  }, [])

  const handleSearch = useCallback(
    (text: string) => {
      const trimmed = text.trim()
      setKeyword(trimmed)
      setSearchText(trimmed)
      setSelectedList(null)
      if (trimmed) void addHistoryWord(trimmed)
      loadResults(trimmed, source, type)
    },
    [source, type, loadResults]
  )

  const handleTypeChange = useCallback(
    (nextType: SearchType) => {
      setType(nextType)
      if (keyword) loadResults(keyword, source, nextType)
    },
    [keyword, source, loadResults]
  )

  const handleSourceChange = useCallback(
    (nextSource: PageSource) => {
      setSource(nextSource)
      if (keyword) loadResults(keyword, nextSource, type)
    },
    [keyword, type, loadResults]
  )

  return (
    <>
      {/* 状态栏透明化由本页自持：v4Tab==='search' 时不渲染 Header，不补会回黑条（同榜单页） */}
      <StatusBar />
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: statusBarHeight }]}>
          {/* 标题行：左标题/副题 + 右上角听歌识曲入口（仅样式四；原侧边栏入口在样式四下随抽屉一同消失） */}
          <View style={styles.titleRow}>
            <View style={styles.titleGroup}>
              <Text size={22} color={theme['c-font']}>
                {t('bottom_nav_search')}
              </Text>
              <Text size={12} color={theme['c-font-label']} style={styles.headerSub}>
                {SEARCH_TYPES.map((item) => t(`search_type_${item}`)).join('、')}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.recognitionBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              onPress={() => void startMusicRecognition()}
            >
              <SvgIcon name="music-recognition" size={24} color={theme['c-font']} />
            </TouchableOpacity>
          </View>

          {/* 搜索框：放大镜 + 输入 + 清除（回车触发搜索） */}
          <View
            style={[
              styles.searchBox,
              { backgroundColor: theme['c-content-background'], borderColor: theme['c-border-background'] },
            ]}
          >
            <Icon name="search-2" size={16} color={theme['c-font-label']} />
            <RNTextInput
              style={[styles.input, { color: theme['c-font'] }]}
              placeholder={`搜索${t('search_type_music')}、${t('search_type_singer')}、${t('search_type_songlist')}`}
              placeholderTextColor={theme['c-font-label']}
              value={keyword}
              returnKeyType="search"
              clearButtonMode="while-editing"
              onChangeText={setKeyword}
              onSubmitEditing={({ nativeEvent }) => {
                inputRef.current?.blur()
                handleSearch(nativeEvent.text)
              }}
            />
          </View>

          {/* 搜索类型：固定式 5 等宽胶囊组 */}
          <View
            style={[
              styles.typePill,
              { backgroundColor: theme['c-primary-light-700-alpha-500'] },
            ]}
          >
            {SEARCH_TYPES.map((item) => {
              const selected = item === type
              return (
                <TouchableOpacity
                  key={item}
                  style={styles.typeItem}
                  activeOpacity={0.75}
                  onPress={() => handleTypeChange(item)}
                >
                  <View
                    style={[
                      styles.typePillItem,
                      {
                        // ⚠️ 未选中也必须显式 transparent：RN Android 动态首设背景会重建
                        // 无圆角的 drawable，导致选中胶囊变方形（挂载即有背景则无此问题）
                        backgroundColor: selected
                          ? theme['c-content-background']
                          : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      size={13}
                      numberOfLines={1}
                      color={selected ? theme['c-font'] : theme['c-font-label']}
                    >
                      {t(`search_type_${item}`)}
                    </Text>
                  </View>
                </TouchableOpacity>
              )
            })}
          </View>

          {/* 平台胶囊：独立按钮、横向滑动（聚合固定第一位） */}
          <ScrollView
            style={styles.sourceScroll}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
          >
            {availableSources.map((item) => {
              const selected = item.id === source
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.sourcePill,
                    {
                      backgroundColor: selected
                        ? theme['c-primary-light-700-alpha-500']
                        : theme['c-content-background'],
                      borderColor: selected ? 'transparent' : theme['c-border-background'],
                    },
                  ]}
                  activeOpacity={0.75}
                  onPress={() => handleSourceChange(item.id)}
                >
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={selected ? theme['c-primary-font-active'] : theme['c-font-label']}
                  >
                    {item.name}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>

        {/* 结果区：整体复用原搜索页 List（BlankView 历史/热搜 + 各类型结果列表） */}
        <View style={styles.content}>
          <SearchList
            ref={listRef}
            onSearch={handleSearch}
            onOpenDetail={(item) => setSelectedList(item)}
          />
        </View>
      </View>
      {/* 歌单详情覆盖层（搜索结果里点歌单 → 本页内铺开，返回收起） */}
      {selectedList ? (
        <View style={[StyleSheet.absoluteFill, styles.detailOverlay]}>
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
    paddingHorizontal: 16,
  },
  // 标题行：左标题组 + 右侧听歌识曲按钮（右上角）
  // marginTop 10 与榜单/我的页统一：三页大标题起始高度一致（状态栏下 10）
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
  },
  // 与 MyPage 顶部按钮同款触区规格（padding 6），图标本体 24
  recognitionBtn: {
    padding: 6,
  },
  headerSub: {
    marginTop: 4,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minWidth: 0,
    marginLeft: 8,
    padding: 0,
    fontSize: 14,
  },
  typePill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    marginTop: 12,
    padding: 3,
  },
  typeItem: {
    flex: 1,
  },
  typePillItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 32,
    borderRadius: 17,
    paddingHorizontal: 4,
  },
  sourceScroll: {
    flexGrow: 0,
    marginTop: 12,
  },
  sourcePill: {
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  content: {
    flex: 1,
    marginTop: 6,
  },
  detailOverlay: {
    zIndex: 2,
  },
})
