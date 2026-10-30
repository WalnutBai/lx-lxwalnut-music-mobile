/**
 * 本地曲库「三段式」侧边抽屉 —— 1:1 对齐下游 `ui/home/LocalMusicScreen.kt:520-750`。
 *
 * ## 三段式（顺序不可换，`LocalMusicScreen.kt:538-664`）
 * 1. **检索入口行**（`:538-544`，定义 `:721-750`）：不是输入框，是跳「库内搜索页」的入口行。
 * 2. **当前平台折叠区块**（`:545-589`）：平时只显示当前平台一行，点它展开全部，选中即切换并收起。
 * 3. **「音乐库」大卡**（`:591-658`）：全部库内视图压平进同一张卡，**最多露 8 行**（48×8），
 *    超出时容器高度锁定、内部滚动（`:455-465`、`:593-608`）。
 *
 * ## 三条必须守住的口径
 * 1. **尺寸只从 `theme/sectionMetrics` 的 `LIB` 段取**（管理员：dp 常量只有一个来源），本文件不写数字字面量。
 * 2. **`createStyle` 内部会再走一次 `getLayoutScale`**（`utils/tools.ts:579-606`），所以样式表里写**下游 dp 原值**；
 *    只有「行内计算的 maxHeight」需要自己调 `getLayoutScale`，否则会二次缩放。
 *    同理 `Icon` 的 `size` 与 `Text` 的 `size` 都在组件内部换算，传 dp 原值即可。
 * 3. **底部让位走 Dock 的出口** `useDrawerOverlaySafePadding()`（导航栏 + 150，`LocalMusicScreen.kt:659-663`），
 *    **不是** `useBottomDockSafePadding()`（160）。两者差 10dp 且不许归一，见 `dockClearance.ts` 注释。
 *
 * ## 上游没有的条目，这里不造
 * 下游抽屉有 11 个库内视图（音乐库/本地歌单/文件夹歌单/文件夹层次/艺术家/专辑/作曲家/编曲家/作词家/年份/流派），
 * 上游 `Views/LocalMusic` 目前只有 5 个（全部歌曲/文件夹/专辑/歌手/配置）。**没实现的不列在抽屉里**，
 * 不用灰条、不弹「敬请期待」——那是造数据。缺哪条见 `memory/域-本地.md` §6 差距表。
 */
import { memo, useCallback, useMemo, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { getLayoutScale } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { LIB } from '@/theme/sectionMetrics'
import useBottomInset from '@/hooks/useBottomInset'
/** 抽屉内列表底部让位（含系统导航栏）：下游 `LocalMusicScreen.kt:659-663` 的 `navigationBars + 150.dp` */
const DRAWER_OVERLAY_CLEARANCE = 150

export interface LibraryPlatformItem {
  id: string
  label: string
  /** IcoMoon 图标名（`src/resources/fonts/selection.json` 里的名字） */
  icon?: string
}

export interface LibrarySectionItem {
  id: string
  label: string
  icon?: string
}

export interface LibraryDrawerProps {
  /** 抽屉内容宽度（**已换算**，由调用方按屏宽 × LIB.widthRatio 算好） */
  width: number
  platforms: LibraryPlatformItem[]
  currentPlatform: string
  onSelectPlatform: (id: string) => void
  sections: LibrarySectionItem[]
  currentSection: string
  onSelectSection: (id: string) => void
  onOpenSearch: () => void
  /**
   * 是否显示检索入口行（下游第一段，`:538-544`）。
   *
   * **上游当前没有库内搜索页**：`navigation/screenNames.ts` 的 21 个常量里没有搜索路由，
   * `navigation.ts` 的 12 个 `push*`（`:151/286/320/425/594/629/722/782/831/876/921/972`）也没有。
   * 所以这里传 `false` —— 一个点了没反应的入口行比没有更差，会让人以为库内搜索已经能用了。
   * 等那个页面建出来（规格见 `memory/域-本地.md` §7）再把 `true` 打开。
   */
  showSearchEntry?: boolean
  /** 卡片尾部追加项（下游是「配置 / 曲库分析 / 音乐库与扫描」，`LocalMusicScreen.kt:625-657`） */
  footerEntries?: { id: string; label: string; onPress: () => void }[]
}

/** 上游 IcoMoon 只有 53 个字形，这里用现有名字；下游那套彩图标我们一个都没有，不做伪配色替换 */
const PLATFORM_ICONS: Record<string, string> = {
  local: 'home',
  webdav: 'sd-card',
  onedrive: 'download-2',
  xiaoai: 'volume-higt',
}
const DEFAULT_PLATFORM_ICON = 'music_time'
const DEFAULT_SECTION_ICON = 'music_time'

export default memo(function LibraryDrawer({
  width,
  platforms,
  currentPlatform,
  onSelectPlatform,
  sections,
  currentSection,
  onSelectSection,
  onOpenSearch,
  showSearchEntry = true,
  footerEntries,
}: LibraryDrawerProps) {
  const theme = useTheme()
  const t = useI18n()
  const bottomInset = useBottomInset()
  const bottomClearance = bottomInset + DRAWER_OVERLAY_CLEARANCE
  // 下游：默认收起，只显示当前平台；点一次展开，选中即收起（`LocalMusicScreen.kt:531`、`:567-588`）
  const [platformExpanded, setPlatformExpanded] = useState(false)

  const currentPlatformIndex = useMemo(() => {
    const index = platforms.findIndex((item) => item.id === currentPlatform)
    return index < 0 ? 0 : index
  }, [platforms, currentPlatform])

  const visiblePlatforms = useMemo(
    () =>
      platformExpanded
        ? platforms
        : platforms.slice(currentPlatformIndex, currentPlatformIndex + 1),
    [platformExpanded, platforms, currentPlatformIndex]
  )

  const handlePlatformPress = useCallback(
    (id: string) => {
      // 展开态点选中项 = 切平台并收起；收起态点当前项 = 展开（下游 `:579-586`）
      if (platformExpanded) {
        onSelectPlatform(id)
        setPlatformExpanded(false)
      } else {
        setPlatformExpanded(true)
      }
    },
    [platformExpanded, onSelectPlatform]
  )

  // 容器内内容区最多 8 行（外部 ScrollView 已缩放，故这里自己换算）
  const cardMaxHeight = useMemo(
    () => getLayoutScale(LIB.rowHeight + LIB.rowMarginV * 2) * LIB.maxVisibleRows,
    []
  )

  return (
    <View style={[styles.container, { width, backgroundColor: theme['c-content-background'] }]}>
      {/* ① 检索入口行（下游 `:538-544`）—— 上游无库内搜索页时整行不渲染，见 `showSearchEntry` 注释 */}
      {showSearchEntry ? (
        <TouchableOpacity
          style={[styles.searchRow, { backgroundColor: theme['c-primary-background'] }]}
          activeOpacity={0.75}
          onPress={onOpenSearch}
        >
          <Icon name="search-2" size={LIB.searchIcon} color={theme['c-primary']} />
          <Text
            size={LIB.searchFont}
            color={theme['c-font']}
            style={styles.searchLabel}
            numberOfLines={1}
          >
            {t('list_search_placeholder')}
          </Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.gap10} />

      {/* ② 当前平台折叠区块（下游 `:545-589`）*/}
      <View style={[styles.card, { backgroundColor: theme['c-primary-background'] }]}>
        {visiblePlatforms.map((platform) => {
          const selected = platform.id === currentPlatform
          return (
            <TouchableOpacity
              key={platform.id}
              style={styles.rowWrap}
              activeOpacity={0.75}
              onPress={() => handlePlatformPress(platform.id)}
            >
              <View
                style={[
                  styles.row,
                  selected ? { backgroundColor: theme['c-primary-background-hover'] } : null,
                ]}
              >
                <Icon
                  name={platform.icon ?? PLATFORM_ICONS[platform.id] ?? DEFAULT_PLATFORM_ICON}
                  size={LIB.rowIcon}
                  color={theme['c-primary']}
                />
                <Text
                  size={LIB.rowFont}
                  color={theme['c-font']}
                  style={[styles.rowLabel, selected ? styles.rowLabelActive : null]}
                  numberOfLines={1}
                >
                  {platform.label}
                </Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      <View style={styles.gap12} />

      {/* ③ 「音乐库」大卡（下游 `:591-658`）：露 8 行，超出内部滚。
          数据域还没把库内视图的受控入口开出来时 `sections` 为空，此时**整块不渲染**——
          不画一张空卡，也不摆灰色占位项，那会让人以为功能已经在了。 */}
      {sections.length > 0 || footerEntries?.length ? (
        <ScrollView style={styles.outerScroller} showsVerticalScrollIndicator={false}>
          <View style={[styles.card, { backgroundColor: theme['c-primary-background'] }]}>
            <ScrollView
              style={[styles.innerScroller, { maxHeight: cardMaxHeight }]}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {sections.map((section) => {
                const selected = section.id === currentSection
                return (
                  <TouchableOpacity
                    key={section.id}
                    style={styles.rowWrap}
                    activeOpacity={0.75}
                    onPress={() => onSelectSection(section.id)}
                  >
                    <View
                      style={[
                        styles.row,
                        selected ? { backgroundColor: theme['c-primary-background-hover'] } : null,
                      ]}
                    >
                      <Icon
                        name={section.icon ?? DEFAULT_SECTION_ICON}
                        size={LIB.rowIcon}
                        color={selected ? theme['c-primary'] : theme['c-font-label']}
                      />
                      <Text
                        size={LIB.rowFont}
                        color={theme['c-font']}
                        style={[styles.rowLabel, selected ? styles.rowLabelActive : null]}
                        numberOfLines={1}
                      >
                        {section.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )
              })}
              {footerEntries?.map((entry) => (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.rowWrap}
                  activeOpacity={0.75}
                  onPress={entry.onPress}
                >
                  <View style={styles.row}>
                    <Icon name="setting" size={LIB.rowIcon} color={theme['c-font-label']} />
                    <Text
                      size={LIB.rowFont}
                      color={theme['c-font']}
                      style={styles.rowLabel}
                      numberOfLines={1}
                    >
                      {entry.label}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* 让位：迷你播放条 + 底栏悬浮在抽屉之上（下游 `:659-663`）*/}
          <View style={{ height: bottomClearance }} />
        </ScrollView>
      ) : (
        <View style={{ height: bottomClearance }} />
      )}
    </View>
  )
})

/**
 * ⚠️ 样式表里写的都是**下游 dp 原值**：`createStyle` 会对
 * padding/margin/height/width 再走一次 `getLayoutScale`（`utils/tools.ts:579-606`）。
 * 在这里预先 `scaleSizeW` 会二次缩放 —— 与 Dock 出口那条坑同源。
 */
const styles = createStyle({
  container: {
    flex: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: LIB.rowMarginH,
    paddingHorizontal: LIB.searchRowPaddingH,
    paddingVertical: LIB.searchRowPaddingV,
    borderRadius: LIB.searchRowRadius,
  },
  searchLabel: {
    flex: 1,
    marginLeft: 12,
  },
  gap10: {
    height: 10,
  },
  gap12: {
    height: 12,
  },
  outerScroller: {
    flex: 1,
  },
  innerScroller: {
    flexGrow: 0,
  },
  card: {
    marginHorizontal: LIB.rowMarginH,
    paddingVertical: LIB.cardPaddingV,
    borderRadius: LIB.cardRadius,
  },
  rowWrap: {
    marginHorizontal: 6,
    marginVertical: LIB.rowMarginV,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: LIB.rowHeight,
    paddingHorizontal: LIB.rowPaddingH,
    borderRadius: LIB.rowRadius,
  },
  rowLabel: {
    flex: 1,
    marginLeft: 12,
  },
  rowLabelActive: {
    fontWeight: '700',
  },
})
