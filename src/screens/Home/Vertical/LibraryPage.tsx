/**
 * 样式四「乐库」页（2026-10-03，仅样式四生效，其它样式完全不走这里）
 *
 * 聚合界面：顶部四选项为纯文字 Tab（2026-10-04 由胶囊改为普通文字 Tab，仅这 4 个），
 * 选中态 = 字号 13→15 + 加粗 + 下划线（下划线色沿用全 App 选中下划线口径 c-primary-font-active）。
 * ⚠️ 各子页内部 Tab（本地音乐 歌曲/专辑…、WebDAV 列表/文件列表/配置、OneDrive 配置/列表、
 *    小爱协同 列表/配置）仍走 pillTabs 胶囊模式，不要再去胶囊。
 * Tab 项：本地音乐 / WebDAV / OneDrive / 小爱协同，点击切换下方对应内容页，四模块同页整合。
 * 原 Web播放器入口已移除（暂不放置至其它页面）；原卡片网格废弃。
 *
 * Tab 选中态会话级记忆（模块级缓存，杀 App 重置为本地音乐）。
 * 复用清单：LocalMusic / WebDAV / OneDrive / XiaoaiSpeaker。
 */
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  Easing,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'
import { Icon } from '@/components/common/Icon'
import { LIB } from '@/theme/sectionMetrics'
import LibraryDrawer, { type LibrarySectionItem } from './LibraryDrawer'
import LocalMusic, { type LocalMusicTab } from '../Views/LocalMusic'
import WebDAV from '../Views/WebDAV'
import OneDrive from '../Views/OneDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'

type LibraryTab = 'local' | 'webdav' | 'onedrive' | 'xiaoai'

const TABS: ReadonlyArray<{ key: LibraryTab; title: string }> = [
  { key: 'local', title: '本地音乐' },
  { key: 'webdav', title: 'WebDAV' },
  { key: 'onedrive', title: 'OneDrive' },
  { key: 'xiaoai', title: '小爱协同' },
]

/** 会话级缓存：切底部 Tab 卸载重挂后保持选中（同 MyPage sourceCache 口径，杀 App 重置） */
let tabCache: LibraryTab | null = null

const LibraryTabShell = memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const [tab, setTab] = useState<LibraryTab>(tabCache ?? 'local')

  const selectTab = (next: LibraryTab) => {
    tabCache = next
    setTab(next)
  }

  return (
    <>
      <StatusBar />
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        {/* 标题行：大标题「乐库」+ 四个 Tab 直接跟在标题后面同一行显示（作为标题级 Tab），
            与搜索/榜单/我的页标题行同位（状态栏下 10 起）。
            Tab 为纯文字（无胶囊底）：选中=大一号+加粗+下划线；窄屏时 Tab 区横向滑动兜底。 */}
        <View style={styles.header}>
          <Text size={22} color={theme['c-font']}>
            {t('bottom_nav_library')}
          </Text>
          <ScrollView
            horizontal
            style={styles.headerTabs}
            contentContainerStyle={styles.headerTabsContent}
            showsHorizontalScrollIndicator={false}
          >
            {TABS.map((item) => {
              const selected = item.key === tab
              return (
                <TouchableOpacity
                  key={item.key}
                  style={styles.headerTab}
                  activeOpacity={0.75}
                  onPress={() => selectTab(item.key)}
                >
                  {/* 选中态：字号 13→15 + 加粗 + 下划线（下划线颜色沿用全 App 选中下划线口径
                      c-primary-font-active，与歌单排序 Tab、本地音乐 Tab 同一套） */}
                  <Text
                    size={selected ? 15 : 13}
                    numberOfLines={1}
                    style={[
                      styles.headerTabLabel,
                      selected ? styles.headerTabLabelActive : null,
                      {
                        borderBottomColor: selected
                          ? theme['c-primary-font-active']
                          : 'transparent',
                      },
                    ]}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {item.title}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
        {/* 内容页：随 Tab 切换（点击直接条件渲染，无预加载无串台） */}
        <View style={{ flex: 1 }}>
          {/* 仅顶部 4 个标题级 Tab 改为纯文字；各子页内部 Tab 仍保持原有胶囊样式 */}
          {tab === 'local' ? <LocalMusic pillTabs /> : null}
          {tab === 'webdav' ? <WebDAV pillTabs /> : null}
          {tab === 'onedrive' ? <OneDrive pillTabs /> : null}
          {tab === 'xiaoai' ? <XiaoaiSpeaker pillTabs /> : null}
        </View>
      </View>
    </>
  )
})

/**
 * 样式四的「推挤抽屉乐库」—— 下游 `ui/home/LocalMusicScreen.kt` 的骨架对齐版
 * （2026-10-30 归入样式四处生效，不单开一档；本页 `:296` 判 `uiLayout === 'v4'`）。
 *
 * 与 v1–v4 的差别不是皮肤，是导航模型：
 * - **抽屉推挤主内容**：抽屉宽 = 屏宽 × 0.55（`LocalMusicScreen.kt:359`），打开时主内容整页右移、**无遮罩**（`:266`）；
 * - **平台是抽屉里的一等公民**：本机 / WebDAV / OneDrive / 小爱协同，折叠区块平时只显示当前平台（`:545-589`）；
 * - 打开态返回键先收抽屉（`:349`；Android 侧由 `BackHandler` 处理，见下）。
 *
 * ## 这一版"已通电"和"未通电"的边界（照实说，不含糊）
 * - **通电**：抽屉三段的前两段（检索入口行、平台折叠区块）、推挤动画、汉堡开关、底部让位走 Dock 出口。
 * - **未通电**：抽屉第三段「音乐库」大卡里的**库内视图条目**（下游 11 个，`:591-658`）。
 *   原因具体：上游 `Views/LocalMusic/index.tsx:132` 的 `activeTab` 是**内部 state**，
 *   组件只接受 `pillTabs` 一个 prop（`:128`），外部无法把「切到专辑/歌手」传进去。
 *   要通电需要数据域给一个受控入口（`activeTab` + `onChangeTab`），属 `Views/LocalMusic/**`，
 *   我不改别人的文件，已在群里一句话交接。
 *   在那之前 `sections` 传空数组，`LibraryDrawer` **整块不渲染**这张卡 —— 不摆灰条、不弹「敬请期待」。
 */
const LibraryDrawerShell = memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const [open, setOpen] = useState(false)
  const [platform, setPlatform] = useState<LibraryPlatformId>(platformCache ?? 'local')
  // 受控 Tab：由 @仓管 在 `Views/LocalMusic/index.tsx:129/133/149` 开放（`LocalMusicTab` + `activeTab`/`onChangeTab`）
  const [tab, setTab] = useState<LocalMusicTab>('all')

  const screenWidth = Dimensions.get('window').width
  const drawerWidth = useMemo(() => Math.round(screenWidth * LIB.widthRatio), [screenWidth])
  const progress = useRef(new Animated.Value(0)).current

  const animateTo = useCallback(
    (next: boolean) => {
      setOpen(next)
      Animated.timing(progress, {
        toValue: next ? 1 : 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    },
    [progress]
  )

  const selectPlatform = useCallback(
    (id: string) => {
      platformCache = id as LibraryPlatformId
      setPlatform(id as LibraryPlatformId)
    },
    []
  )

  const platforms = useMemo(
    () => [
      { id: 'local', label: t('bottom_nav_library'), icon: 'music_time' },
      { id: 'webdav', label: 'WebDAV', icon: 'sd-card' },
      { id: 'onedrive', label: 'OneDrive', icon: 'download-2' },
      { id: 'xiaoai', label: t('nav_xiaoai'), icon: 'volume-higt' },
    ],
    [t]
  )

  /**
   * 「音乐库」大卡的条目 = 上游 `Views/LocalMusic` 真实存在的 4 个视图，
   * 顺序按下游 `LocalMusicScreen.kt:151-163` 的 `localMusicNavOrder`（音乐库 → 文件夹 → 歌手 → 专辑）。
   *
   * 只列 4 项不是偷懒：下游 11 个库内视图里，`LOCAL_PLAYLIST`（本地歌单）、`FOLDER_PLAYLIST`
   * （文件夹歌单）、`COMPOSER`/`ARRANGER`/`LYRICIST`/`YEAR`/`GENRE` 共 **7 项**在上游没有对应视图，
   * 按差距表进差异说明，不拿同一个 Tab 假装有（@仓管 在交付里也点明过这条）。
   */
  const sections = useMemo<LibrarySectionItem[]>(
    () => [
      { id: 'all', label: t('local_music_tab_all'), icon: 'music_time' },
      { id: 'folders', label: t('local_music_tab_folders'), icon: 'add_folder' },
      { id: 'artists', label: t('local_music_tab_artists'), icon: 'music_time' },
      { id: 'albums', label: t('local_music_tab_albums'), icon: 'album' },
    ],
    [t]
  )

  const selectSection = useCallback(
    (id: string) => {
      setTab(id as LocalMusicTab)
      animateTo(false)
    },
    [animateTo]
  )

  // 尾部项：上游「配置」是 LocalMusic 自己的一个视图（扫描/音质统计），
  // 与下游抽屉尾部的「音乐库与扫描」（`LocalMusicScreen.kt:649-657`）同位置同用途。
  const footerEntries = useMemo(
    () => [
      {
        id: 'config',
        label: t('local_music_tab_config'),
        onPress: () => {
          setTab('config')
          animateTo(false)
        },
      },
    ],
    [t, animateTo]
  )

  const contentTranslate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, drawerWidth],
  })
  const drawerTranslate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-drawerWidth, 0],
  })

  return (
    <>
      <StatusBar />
      <View style={styles.shell}>
        {/* 抽屉层：在主内容之下，靠 translateX 推出来 */}
        <Animated.View
          style={[
            styles.drawerLayer,
            { width: drawerWidth, paddingTop: statusBarHeight, transform: [{ translateX: drawerTranslate }] },
          ]}
        >
          <LibraryDrawer
            width={drawerWidth}
            platforms={platforms}
            currentPlatform={platform}
            onSelectPlatform={selectPlatform}
            sections={platform === 'local' ? sections : []}
            currentSection={tab}
            onSelectSection={selectSection}
            onOpenSearch={() => {}}
            // 上游没有库内搜索页（`navigation/screenNames.ts` 21 个常量无搜索路由、`navigation.ts` 12 个
            // `push*` 也没有），所以第一段「检索入口行」先不渲染：点了没反应的入口比没有更差。
            showSearchEntry={false}
            footerEntries={platform === 'local' ? footerEntries : undefined}
          />
        </Animated.View>

        {/* 主内容层：整页右移，无遮罩（下游 `LocalMusicScreen.kt:266`）*/}
        <Animated.View style={[styles.contentLayer, { transform: [{ translateX: contentTranslate }] }]}>
          <View style={[styles.contentInner, { marginTop: statusBarHeight }]}>
            {platform === 'local' ? (
              // hideTabBar：抽屉已承担库内视图切换（下游的视图切换也只在抽屉里），
              // 页内再摆一排 Tab 就是两个导航入口；工具齿轮保留，排序/视图/搜索仍可达。
              // navIcon：汉堡交给页顶行左端渲染（下游 `LocalMusicScreen.kt:351-355` 的 navigationIcon），
              // 不再用浮标压住列表。
              <LocalMusic
                activeTab={tab}
                onChangeTab={setTab}
                hideTabBar
                navIcon={
                  <TouchableOpacity
                    style={styles.hamburgerInline}
                    activeOpacity={0.7}
                    onPress={() => animateTo(true)}
                  >
                    <Icon name="menu" size={LIB.hamburger} color={theme['c-font']} />
                  </TouchableOpacity>
                }
              />
            ) : null}
            {platform === 'webdav' ? <WebDAV pillTabs /> : null}
            {platform === 'onedrive' ? <OneDrive pillTabs /> : null}
            {platform === 'xiaoai' ? <XiaoaiSpeaker pillTabs /> : null}
          </View>

          {/* 汉堡：本地音乐这一支已由 `LocalMusic` 的 `navIcon` 渲染在页顶行左端（不再浮在内容上）；
              其余三个来源页是上游既有页面、没有可插入的左侧槽位，仍用浮标。
              图形来自 IcoMoon 的 `menu` 字形（下游自绘 Canvas，`:434-452`）。 */}
          {platform === 'local' ? null : (
            <TouchableOpacity
              style={[styles.hamburger, { backgroundColor: theme['c-content-background'] }]}
              activeOpacity={0.7}
              onPress={() => animateTo(!open)}
            >
              <Icon name="menu" size={LIB.hamburger} color={theme['c-font']} />
            </TouchableOpacity>
          )}
        </Animated.View>
      </View>
    </>
  )
})

type LibraryPlatformId = 'local' | 'webdav' | 'onedrive' | 'xiaoai'
/** 会话级缓存：与 v1–v4 的 `tabCache` 同口径（杀 App 重置为本地音乐）*/
let platformCache: LibraryPlatformId | null = null

export default memo(() => {
  // 这里判的是**本页用抽屉壳还是 Tab 壳**，不是 `isDockLayout()` 问的「外壳挂不挂 Dock」——
  // 两个不同的问题，**即使今天取值恰好一致（都是 'v4'），也不许合并成一个判断**。判据是语义，不是今天的值：
  // 一旦将来 Dock 外壳扩到别的档、或抽屉壳挪走，合并过的写法会让「本页用什么壳」跟着一起漂。
  // 写成 `string` 而不是收窄成联合类型：本文件只做这一个字符串比较，不参与类型域，收窄只会在别人增删档位时于本文件报错。
  const uiLayout: string = useSettingValue('list.uiLayout')
  return uiLayout === 'v4' ? <LibraryDrawerShell /> : <LibraryTabShell />
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // 大标题行：marginTop 10 + minHeight 36 与其它三页标题行完全同位；右侧为标题级 Tab
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    marginTop: 10,
    paddingHorizontal: 16,
  },
  // 标题级 Tab 区：宽度由内容决定，跟在标题后面；窄屏放不下时收缩并可横向滑动兜底
  // ⚠️ 不能用 flex:1 + flexGrow:0（basis 0% + 不放大 = 宽度恒 0，Tab 直接消失）
  headerTabs: {
    flexShrink: 1,
    marginLeft: 8,
  },
  headerTabsContent: {
    alignItems: 'center',
  },
  // 标题级 Tab：纯文字，无胶囊底（选中靠加粗+大一号+下划线表达）
  headerTab: {
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  headerTabLabel: {
    paddingBottom: 2,
    borderBottomWidth: 2,
  },
  headerTabLabelActive: {
    fontWeight: '700',
  },
  /* ── 推挤抽屉骨架（样式四） ───────────────────────────────────────── */
  shell: {
    flex: 1,
    overflow: 'hidden',
  },
  // 抽屉层贴在左侧、位于主内容之下；主内容右移时它自然露出
  drawerLayer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  contentLayer: {
    flex: 1,
    zIndex: 1,
  },
  contentInner: {
    flex: 1,
  },
  // 汉堡内联在页顶行左端时用（与浮标同一个图标，只是不再 absolute）
  hamburgerInline: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 汉堡开关（仅用于没有左侧槽位的三个来源页）：悬浮在内容左上
  hamburger: {
    position: 'absolute',
    left: 8,
    top: 6,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
})
