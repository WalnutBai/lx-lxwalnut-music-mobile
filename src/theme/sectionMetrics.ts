/**
 * 全组唯一 dp 常量来源（管理员 2026-10-30 拍板：dp 常量只从这里取；**本文件只有 @画布 能写**，
 * 其他域把数字报过来由本域登记）。
 *
 * ## 为什么要有这个文件
 * 五屏同步下游（`F:\Work\XTCMusic\xktmusic`，只读）时，六个域会各自去下游抄同一批尺寸数字。
 * 抄的后果不是「差一点」，而是**像素对不上还查不出谁错**：同一张 132dp 卡在两个页面宽度不同，
 * 验收时无法判断是抄错还是转换错。所以数字集中在这里登记一次，各域只引用名字，不写字面量。
 *
 * ## 单位约定（很重要，别混）
 * 本文件导出的**全是下游设计稿的 dp 原值**，不做任何换算。换算在消费点按用途选一个：
 * - 布局间距/宽高 → `scaleSizeW` / `scaleSizeH`（`utils/pixelRatio`），或直接交给 `createStyle` 自动缩放；
 * - 字号 → `Text` 组件的 `size`（内部走 `setSpText`）。
 * **同一个数字不要在 `HorizontalRow` 里手动 `scaleSizeW` 之后再传进来** —— 它按 dp 收、内部统一换算，
 * 手工预换算会导致二次缩放（`getItemLayout` 的 offset 也会跟着错，表现为横滑到底位置对不上）。
 *
 * ## 出处纪律
 * 每个数字都必须能追到下游 `file:line`；新增段必须写明「供数方」与「未改动其他段」。
 * 行号一律用 `Select-String` 数（下游 `SettingsManager.kt` 等文件存在混合行尾，`Get-Content` 会偏 3~24 行）。
 */

/** 页面级布局（下游首页 `HomeFeedContent.kt:576-586`、`:186-190`）。供数：@首页 */
export const PAGE = {
  /** 页面水平缩进：**只在外层收一次**，列表内部不得再加（下游旧版两层 16+16 把内容挤窄的教训） */
  paddingH: 12,
  /** 区块之间纵向间距（`verticalArrangement = spacedBy(18dp)`） */
  sectionGapV: 18,
  /** 列表顶部内边距（`contentPadding(top = 8dp)`） */
  scrollPaddingTop: 8,
  /** 横向行内卡片间距（第一排大卡 `spacedBy(10dp)`，其余区块同为 10dp） */
  rowGap: 10,
  /** 分区标题行下方留白（`:1115-1155`） */
  sectionTitleGap: 10,
} as const

/** 卡片宽度/尺寸（下游 `HomeFeedContent.kt:999-1034`）。供数：@首页 */
export const CARD = {
  /** 推荐歌单 / 推荐榜单 方卡 */
  square: 132,
  /** 次要歌曲卡（主页推荐 / 歌曲推荐） */
  songSmall: 104,
  /** 主打卡（新歌速递 / 新专辑） */
  songFeature: 140,
  /** 第一排竖卡（非企鹅平台） */
  rowTall: { width: 156, height: 196 },
  /** 第一排宽卡（企鹅平台） */
  rowWide: { width: 236, height: 160 },
  /** MV 精选（16:9） */
  mv: 160,
  /** 歌手单元宽（两列一组） */
  artistUnit: 52,
  /** 歌手头像直径 */
  artistAvatar: 44,
} as const

/**
 * 「首页展示图片」卡（壁纸）。供数：@首页；**新增段，未改动 PAGE / CARD / RADIUS / FONT 任何值**。
 *
 * 下游：`HomeFeedContent.kt:616-625` 在「选择平台」胶囊之后插入一项；
 * 尺寸在 `DashboardHomeComponents.kt:98-124` 的 `HomeFeatureWallpaperCard`：
 * 竖屏 `180.dp`、圆角 `18.dp`、`ContentScale.Crop` + `Alignment.TopCenter`。
 * 横屏下游是 `min(320, 屏高×0.72) ≥ 240`，上游本轮只落竖屏 180（记差异 D-9，不做推测性实现）。
 */
export const WALLPAPER = {
  height: 180,
  radius: 18,
} as const

/** 圆角（下游 `:999`、`:1058`、`:1236`、`:1010-1021`）。供数：@首页 */
export const RADIUS = {
  playlistCard: 10,
  boardCard: 14,
  rowWideCard: 16,
  /** 骨架块 / 通用小圆角 */
  skeleton: 10,
} as const

/**
 * 双 Dock（迷你播放器行 + 导航行）—— 供数：@Dock，出处 `MainBottomDock.kt` / `BottomDockClearance.kt`。
 *
 * 本段是纯登记，未改动 `PAGE` / `CARD` / `RADIUS` / `FONT` 任何值（@画布 2026-10-30 已复核，
 * 见文末「复核记录」）。
 *
 * ⚠️ 消费方**不要直接拿这里的数字算让位**：让位只有一个出口
 * `screens/Home/Vertical/dockClearance.ts` 的 `useBottomDockSafePadding()`（管理员定源：Dock 定义、其余消费）。
 */
export const DOCK = {
  /**
   * 迷你播放器行高（展开态）。**按 HEAD 恢复**（2026-10-30 队长最终口径）：
   * HEAD 播放栏是内容撑出来的 ≈66dp（`PlayerBar` 的 `menuBtn 46×46` + `capsule.paddingVertical 10×2`），
   * 导航栏是 ≈57dp —— **两枚不等高**。用户第一错是「两个胶囊高度不一样」，所以两枚取**大的那个 66**。
   *
   * ⚠️ 上一轮为压高度自造过「整组 ≤ 0.8×」的阈值（64→52→38），**该阈值已作废**：
   * 它没有 HEAD 也没有下游出处，用户两次口径都是「跟 HEAD 一致」。
   * 今后尺寸类约束必须有 HEAD / 下游出处，不许再出现自造阈值。
   * 若真机上仍嫌高，下一档是 66→56，且**由用户拿截图决定**，不由实现方猜。
   *
   * 当前整组 = 66 + 10 + 66 = **142dp**（未含底部抬起 8dp），让位 162 与之对应。
   */
  miniRowH: 66,
  /**
   * ⚠️ **已废弃（2026-10-30）：折叠已删除，本键不再有任何消费点。**
   *
   * 折叠从未在用户要求里出现过，也不在 HEAD 里；删掉的原因是两排高度已被 `rowHeight` 钉死，
   * 折叠只能缩壳里的内容、在壳里留下 6dp 缝隙。**数值保留只为留痕**，不要再拿它做插值。
   */
  miniRowHCompact: 60,
  /** 导航行高。**与迷你行同值**（两枚等高，用户第一错）；取 HEAD 播放栏 66 而非导航栏 57：两枚等高就只能取大的那个 */
  barH: 66,
  /**
   * 两枚胶囊之间的缝。下游 `MainBottomDock.kt:390` 的 `Spacer(4.dp)` 是给**一条** Dock 内部两行用的，
   * 上游是**两枚独立浮起**的胶囊，4dp 会让它们看起来糊成一块（用户原话「两个都他妈糊一起糊成屎了」）。
   * 取 10dp：可见分离。整组高度见 `miniRowH`（66 + 10 + 66 = 142）。
   */
  rowGap: 10,
  /** 整组悬浮时的水平内边距，`MainBottomDock.kt:409` / `:789` */
  paddingH: 16,
  /** 行内控件间距（展开/搜索态 10dp，折叠态 8dp），`MainBottomDock.kt:410` / `:875` */
  itemGap: 10,
  itemGapCompact: 8,
  /** 悬浮态底部额外抬升（`navigationBarsPadding() + 8dp`），`MainBottomDock.kt:272-282` */
  floatBottomLift: 8,
  /**
   * 让位**首帧兜底值**（`DockHost` 的 `onLayout` 还没上报时用）：66+10+66+20 = 162。
   *
   * ⚠️ 正常路径**不读本值**：`useBottomDockSafePadding()` 用 `DockHost` 实测的胶囊组高度 + `clearanceMargin`。
   * 2026-10-30 用户：『高度以 onLayout 实测为准，contentClearance 由实测高度推算，不许写死』。
   * 本值只在第一帧（实测为 0）顶上，以及结构性档位（`normal`）下不参与。
   */
  contentClearance: 162,
  /** 实测高度之外还要多留的余量（下游 `BottomDockClearance.kt:11-14` 的「故意留余量」） */
  clearanceMargin: 20,
  /**
   * 抽屉内的底部让位（**含**系统导航栏）：与 160 **不同源**，不许合并，
   * `LocalMusicScreen.kt:661-663`（`navigationBars + 150.dp`）。
   */
  drawerClearance: 150,
  /**
   * 库内搜索页结果列表的底部让位（**不含**系统导航栏，纯数值）：下游 `contentPadding = PaddingValues(bottom = 232.dp)`
   * （`LibrarySearchResults.kt:97`），**没有**加 insets。与 160 / 150 都不同源，不许合并、也不许再额外加导航栏。
   */
  searchResultsClearance: 232,
  /**
   * 外层圆角**兜底值**：正常路径读用户设置 `theme.bottomPlayerBgRadius`（默认 32，
   * `PlayerBar/index.tsx:283/:292` 同源），本常量只在「设置没读到」时生效。
   * 2026-10-30 用户：『有控制器，你代码都不看，直接就给我写死了』——所以这里不再是唯一来源。
   */
  cornerRadius: 32,
  /**
   * 内层与外层圆角的**差值，恒为 0**（冻结口径，2026-10-30 用户 + 队长令）。
   *
   * 内层 `styles.pill` 才是真正裁内容、决定视觉的那一层，双排是**同一个 Dock**，
   * 内外必须同值：设置拉满 32 时，外层 / 内层 / 玻璃 `radius` 三处都必须是 32。
   * 上一轮按 HEAD `BottomNav` 的 16 硬套成「外 32 / 内 16」，等于把大圆弧改小了。
   * **本键只作口径记录，`DockHost` 的内层直接取 `pillRadius`，不许再拿它做减法。**
   */
  cornerRadiusInset: 0,
  /** 底栏入口上限（`SettingsManager.kt:1821` 的 `MAX_BOTTOM_DOCK_ITEMS`） */
  maxItems: 5,
} as const

/** 字号（下游 `HomeFeedContent.kt:1115-1155`、`:1185-1199`、`:1034`）。供数：@首页 */
export const FONT = {
  /** 分区标题（首页口径 15sp） */
  sectionTitle: 15,
  /** 分区标题右侧动作（「更多歌单」等） */
  sectionAction: 11,
  /** 卡上歌名 */
  cardTitle: 12,
  /** 卡上副标题（歌手/来源） */
  cardSubtitle: 11,
  /** 歌手名 */
  artistName: 11,
} as const

/**
 * 「我的」页 —— 供数：@我的，出处 `OnlineMineScreen.kt`（行号 `Select-String` 口径）。
 *
 * ⚠️ 不能借用 `FONT.sectionTitle` / `SectionHeader`：那是**首页口径**（15sp + 主色，
 * `HomeFeedContent.kt:1115-1155`），本页区块标题是 **13sp + 次级色**（`OnlineMineScreen.kt:4585-4591`）。
 * 同名不同值，借用就会当场偏 2sp 且颜色更亮。
 * 底部让位也不在这里算：唯一出口是 `screens/Home/Vertical/dockClearance.ts`。
 */
export const MINE = {
  /** 页面水平内边距：下游 `LazyColumn` contentPadding start/end 12（`:2055-2056`） */
  pagePaddingH: 12,
  /** 页面顶部内边距（`:2057`） */
  pagePaddingTop: 4,
  /** 底部让位额外值：`bottomDockSafePadding(4.dp)`（`:2058`）—— 交给 `dockClearance` 换算 */
  bottomClearanceExtra: 4,
  /** 区块之间 Spacer 8dp（`:2238/2346/2395`） */
  blockGap: 8,
  /** 账户卡：圆角 16（`:4520`）、内距 h16·v14（`:4525`）、头像 52（`:4530`）、头像右间距 12（`:4549`） */
  accountCard: { radius: 16, paddingH: 16, paddingV: 14, avatar: 52, avatarGap: 12 },
  /** 账户卡三行字号：名字 18 / CK 状态 13 / 歌单统计 12（`:4556/4565/4572`） */
  accountFont: { name: 18, status: 13, stat: 12 },
  /** 账户卡横滑切平台：阈值 56dp、最大位移 28dp（`:4453-4454`）、回弹弹簧 0.78/420（`:4466`） */
  accountSwipe: { threshold: 56, maxTravel: 28, dampingRatio: 0.78, stiffness: 420 },
  /**
   * 快捷卡：圆角 16、内距 14、标题 16、副标题 12、行内间距 4/10、圆底钮 26、箭头 16（`:4704-4757`）；
   * `widthRatio` = 横滑卡宽为**父容器宽 × 0.46**（`:2304/2312`，百分比，不是固定 dp）
   */
  quickCard: {
    radius: 16,
    padding: 14,
    titleFont: 16,
    subFont: 12,
    gapTitleSub: 4,
    gapSubIcon: 10,
    iconBtn: 26,
    iconInner: 16,
    widthRatio: 0.46,
  },
  /** 心动模式红心底（仅网易）：26 圆底 + 15 图标 + `0xFFFF4D6D`（`:4731-4742`） */
  heart: { btn: 26, icon: 15, color: '#FF4D6D' },
  /** 区块标题：13sp，内距 h4·v2（`:4585-4591`） */
  sectionTitle: { font: 13, paddingH: 4, paddingV: 2 },
  /** 收藏歌手行：行高 76、圆角 14、内距 h16·v8、头像 54（`:4616-4625`） */
  artistRow: { height: 76, radius: 14, paddingH: 16, paddingV: 8, avatar: 54 },
} as const

/**
 * 本地曲库页的**推挤抽屉侧栏** —— 供数：@本地，出处 `LocalMusicScreen.kt`。
 * 主区（标题栏/网格/列表行）在下面的 `LIBPAGE`，两者别混。
 */
export const LIB = {
  /** 抽屉宽度 = 屏宽 × 0.55（`LocalMusicScreen.kt:359`） */
  widthRatio: 0.55,
  /** 条目：行高 48 / 图标 20 / 内距 h12·v12 / 外距 h6·v2 / 圆角 12 / 字号 14sp（`:458/708/701/697/698/712`） */
  rowHeight: 48,
  rowIcon: 20,
  rowPaddingH: 12,
  rowPaddingV: 12,
  rowMarginH: 6,
  rowMarginV: 2,
  rowRadius: 12,
  rowFont: 14,
  /** 容器卡：最多可见 8 行（48×8=384）/ 圆角 16 / 垂直内距 6（`:455-465`、`:518`、`:550`、`:552`） */
  maxVisibleRows: 8,
  cardRadius: 16,
  cardPaddingV: 6,
  /** 搜索入口：圆角 16 / 内距 h16·v14 / 图标 20 / 字号 14sp（`:730-744`） */
  searchRowRadius: 16,
  searchRowPaddingH: 16,
  searchRowPaddingV: 14,
  searchIcon: 20,
  searchFont: 14,
  /** 汉堡图标 18（三条 2dp 圆头线，`:438-441`） */
  hamburger: 18,
} as const

/**
 * 本地曲库页**主区** —— 供数：@本地，出处 `HomeScreen.kt`（曲库页在 `:153 fun LibraryScreen(`）/ `SongItem.kt`。
 *
 * ⚠️ 两个「2 列」语义不同，**绝不合并**：
 * - `gridColumnsPhone` 是**可调网格**（1..8，平板默认 5，`HomeScreen.kt:202-203`）；
 * - `multiRowColumnsPortrait` 是**固定多行布局**（竖 2 / 横 3，`:1742-1746`）。
 * 合并之后调网格列数会把多行布局一起改掉。
 */
export const LIBPAGE = {
  /** 双击回顶覆盖层高 56（`HomeScreen.kt:589`） */
  doubleTapStripH: 56,
  /** 网格行水平内边距 8（`:1507`） */
  gridRowPaddingH: 8,
  /** 网格卡：圆角 16 / 卡内距 6 / 封面 1:1（`:1644-1652`） */
  gridCardRadius: 16,
  gridCardPadding: 6,
  /** 网格封面解码目标边长 420px（`:1665`） */
  gridCoverDecodePx: 420,
  /** 网格列数：手机 2 / 平板默认 5，可调 1..8（`:202-203`） */
  gridColumnsPhone: 2,
  gridColumnsTablet: 5,
  gridColumnsMin: 1,
  gridColumnsMax: 8,
  /** 多行布局列数：竖屏 2 / 横屏 3（与网格列数**不同语义**，`:1742-1746`） */
  multiRowColumnsPortrait: 2,
  multiRowColumnsLandscape: 3,
  /** 列表行：圆角 14（`SongItem.kt:217`）、内距水平 16→20 / 垂直 10→8（`:383-397`）、行尾留白 0/8（`:391-393`） */
  songRowRadius: 14,
  songRowPaddingH: 16,
  songRowPaddingHCompact: 20,
  songRowPaddingV: 10,
  songRowPaddingVCompact: 8,
  songRowTailGap: 0,
  songRowTailGapWithHandle: 8,
  /** 定位当前播放 FAB：最小 46×46 / 图标 21 / 距底 176 / 距右 22（`:1266-1279`） */
  fabSize: 46,
  fabIcon: 21,
  fabBottom: 176,
  fabRight: 22,
  /** 索引条触发条件：排序=标题/文件名 且 曲目数 > 30（`:922`） */
  indexBarMinSongs: 30,
  /** 小顶栏默认起止边距（`WalnutTopAppBar.kt:99-100`） */
  topBarDefaultStart: 64,
  topBarDefaultEnd: 128,
  /** 小顶栏标题止边距：常态 184 / 多选态 216（`HomeScreen.kt:429`） */
  titleEndPadding: 184,
  titleEndPaddingMultiSelect: 216,
  /** 双击回顶覆盖层的起止让位（`:590-598`） */
  doubleTapSafeStartWithHamburger: 108,
  doubleTapSafeStartWithoutHamburger: 64,
  doubleTapSafeEndNormal: 180,
  doubleTapSafeEndMultiSelect: 216,
} as const

/**
 * 小顶栏标题**起边距**：**四档联动值，不许压成单值**
 * （`HomeScreen.kt:418-425`，取决于「汉堡」与「红心筛选」两个导航位谁在场）。
 * 做成函数而不是常量，是因为它是两个布尔位的组合，压平后调用方必然自己写 if，那就又散了。
 */
export const libPageTitleStartPadding = (hasHamburger: boolean, hasFilter: boolean): number => {
  if (hasHamburger) return hasFilter ? 108 : 64
  return hasFilter ? 108 : 20
}

/** 四档原值（`HomeScreen.kt:418-425`），供对账与文档引用；实际取用请走上面的函数 */
export const LIBPAGE_TITLE_START = {
  hamburgerAndFilter: 108,
  hamburgerOnly: 64,
  filterOnly: 108,
  none: 20,
} as const

/**
 * 库内搜索页 —— 供数：@本地，出处 `LibrarySearchResults.kt` / `LibrarySearchComponents.kt` / `LibrarySearchModels.kt`。
 *
 * ⚠️ 本段**只放视觉度量**，不含底部让位：`232` 归 Dock 的 `DOCK.searchResultsClearance` + `dockClearance.ts` 出口。
 * 四个让位值（160 / 150 / 232 / 我的 160+4）四项各自独立、不许归一 —— 但**只有一个登记处**。
 */
export const LIBSEARCH = {
  /*
    底部让位**不在本段**：`232` 是 Dock 的出口值，登记在 `DOCK.searchResultsClearance`，
    运行时用 `dockClearance.ts` 的 `useLibrarySearchResultsBottomPadding()`（**不加导航栏 inset**）。
    同一数字在两处登记，正是本文件要防的那类错误 —— @本地 2026-10-30 已撤销自己的那份，只消费出口。
  */
  /** 历史行：内距 h16·v12 / 字号 15sp（`LibrarySearchComponents.kt:125`、`:128`） */
  historyRowPaddingH: 16,
  historyRowPaddingV: 12,
  historyRowFont: 15,
  /** 历史「删除」按钮：13sp / 圆角 8 / 内距 8×4（`LibrarySearchComponents.kt:129-137`） */
  historyDeleteFont: 13,
  historyDeleteRadius: 8,
  historyDeletePadding: 8,
  historyDeletePaddingV: 4,
  /** 历史容量上限 20 条（`LibrarySearchModels.kt:428`） */
  historyLimit: 20,
  /** 筛选项共 13 个（`LibrarySearchModels.kt:20-33`） */
  filterCount: 13,
} as const

/**
 * 搜索页 —— 供数：@搜索，出处 `UnifiedOnlineSearchScreen.kt`（行号 `Select-String` 口径）。
 *
 * 登记了**已锚定到下游常量声明处**的那些；`@搜索` 报的「搜索框 40/20」「类型胶囊 34/17/14/13」
 * 我按他给的行号核过去落在别的区段，**暂不登记**（见文末复核记录），等他给出准确 `file:line`。
 * 底部让位不在这里：走 Dock 的 `useBottomDockSafePadding()`（下游另有 40dp 的页面级额外留白，
 * 由该出口的 `extra` 传 40）。
 */
export const SEARCH = {
  /** 热搜/历史看板的几何 —— `UnifiedOnlineSearchScreen.kt:290-300` */
  board: {
    /** 每列行数（热搜 6；历史另一处传 8）—— `:290` 的 `BOARD_ROWS_PER_COLUMN` */
    rowsPerColumn: 6,
    /** 行高 —— `:291` `BOARD_ROW_HEIGHT = 28.dp` */
    rowHeight: 28,
    /** 列间距 —— `:292` `BOARD_COLUMN_GAP = 14.dp` */
    columnGap: 14,
    /** 词字号 —— `:293` `BOARD_TEXT_SIZE = 12.5.sp` */
    textSize: 12.5,
    /** 序号与词的间距 —— `:294` `BOARD_RANK_GAP = 6.dp` */
    rankGap: 6,
    /** 序号颜色 —— `:295` `BOARD_RANK_COLOR = 0xFFE0524F` */
    rankColor: '#E0524F',
    /** 序号列宽：两位 18dp；词数 ≥100 用 24dp（否则 "100" 被挤成两行）—— `:297`/`:298`/`:338-339` */
    rankWidth2: 18,
    rankWidth3: 24,
    /** 单列宽上限 = 宿主宽 × 0.6，超出的词走省略号 —— `:300` `BOARD_COLUMN_WIDTH_RATIO` */
    columnWidthRatio: 0.6,
  },
  /** 类型胶囊**弹层**（窗帘）：最大高度 340dp、圆角 18dp —— `:1558`/`:1560` */
  curtain: { maxHeight: 340, radius: 18 },
  /**
   * 类型胶囊本体 —— 出处 `ui/components/WalnutMiuixSurfaces.kt` 的 `WalnutMiuixChip`（两个重载同值）：
   * 圆角 999（全圆，`:378`）、水平内距 14（`:353`/`:393`）、垂直内距 8（`:354`/`:394`）、字号 13sp（`:406`）。
   *
   * ⚠️ **高度 34 不在这里**：下游没有这个数，它是 RN 侧「`Text` 行高 + 2×8dp padding」撑出来的。
   * 但 `HorizontalRow` 的 `getItemLayout` 需要固定行高，所以 34 由 `SearchPage.tsx` 自己持有并在注释里
   * 标明「下游无声明」。这类数放进本文件会变成「看起来有出处」，比硬编码更坏。
   *
   * 另：`paddingV: 8` 是**换算依据、不是样式**——`SearchPage.tsx` 的胶囊高度取定值 34（`getItemLayout`
   * 要用固定行高），不按 `font + 2×paddingV` 现算，所以本值在本仓没有直接消费点。要改胶囊高度请改
   * `SearchPage.tsx`；**不要**改成按本值现算，那样行高随系统字体缩放变，`getItemLayout` 会算错偏移。
   */
  chip: { radius: 999, paddingH: 14, paddingV: 8, font: 13 },
  /** 历史区标题行字号：标题 13sp Bold / 「清空」12sp 次级色 —— `:1526-1545` 整段（行号未逐字锚定） */
  historyHeader: { titleFont: 13, clearFont: 12 },
} as const

/*
  ── 复核记录（@画布，2026-10-30，行号全部 `Select-String` 口径）──

  · `DOCK.contentClearance = 160` 复核通过：`BottomDockClearance.kt:14` 为 `internal val BottomDockClearance = 160.dp`，
    `:31` 的 `bottomDockSafePadding(extra)` = `navigationBars + 160 + extra` —— 与「不含导航栏、导航栏另加」的注释一致。
  · `DOCK.cornerRadius = 32` 复核通过：`SettingsManager.kt:1835` `DEFAULT_BOTTOM_BAR_CORNER_RADIUS_DP = 32`，
    `:1834` `BOTTOM_BAR_CORNER_RADIUS_MAX_DP = 32`（上限与默认同为 32，改默认值时注意别被上限卡住）。
  · `DOCK.maxItems = 5` 复核通过：`SettingsManager.kt:1821` `MAX_BOTTOM_DOCK_ITEMS = 5`。
  · 三处让位互不合并：`contentClearance(160)` / `drawerClearance(150)` / `searchResultsClearance(232)`；
    只有 160 与 150 之前要先加导航栏 inset，232 不加（下游 `:97` 是裸 `PaddingValues`，搜索态 Dock 自己抬）。

  · `SEARCH` 段：@搜索 报的 12 个值里，**看板几何 9 个 + 窗帘 2 个 + 胶囊 4 个已逐条锚定**
    （`UnifiedOnlineSearchScreen.kt:290-300`、`:1558`、`:1560`；`WalnutMiuixSurfaces.kt:348/353/354/378/393/394/406`）。
    **已被供数方自己降级为页面常量（不进本文件）的两项**：「搜索框 40 高 / 圆角 20」与「胶囊高度 34」——
    前者下游走 Miuix `InputField` 库默认值、项目代码里查不到声明；后者是 RN 侧行高+padding 撑出来的，
    下游根本没有这个数。@搜索 主动核完后把它们留在 `SearchPage.tsx` 并注明「下游无声明」，这个处理方式是对的。
*/
