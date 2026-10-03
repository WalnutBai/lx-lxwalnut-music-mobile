import { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react'
import {
  View,
  BackHandler,
  PanResponder,
  TouchableOpacity,
  StyleSheet,
  TextInput as RNTextInput,
} from 'react-native'
import MusicList, { type MusicListType } from './MusicList'
import songlistState, { type ListInfoItem } from '@/store/songlist/state'
import { ListInfoContext } from './state'
import ActionBar from './ActionBar'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { createStyle, toast } from '@/utils/tools'
import { getIconSize } from '@/utils/pixelRatio'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useBgTune, useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import {
  COVER_RADIUS,
  COVER_SIZE,
  INFO_RISE,
  LANDSCAPE_DESC_MAX_HEIGHT,
  getDetailHeaderHeight,
} from '@/components/listDetailHeaderLayout'
import { setPlaylistTitle, requestFullscreenDetail, releaseFullscreenDetail } from '@/core/common'
import commonState from '@/store/common/state'
import { Icon } from '@/components/common/Icon'
import { useIsWyPlaylistSubscribed, useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { addWySubscribedPlaylist, removeWySubscribedPlaylist } from '@/store/user/action'
import { COMPONENT_IDS } from '@/config/constant'
import { type DetailInfo } from '@/screens/SonglistDetail/Header.tsx'
import playerState from '@/store/player/state'
import { LIST_IDS, SOURCE_BRAND_COLORS } from '@/config/constant'
import listState from '@/store/list/state'
import { usePlayerMusicInfo } from '@/store/player/hook.ts'
import FloatingMultiSelectBar from '@/components/FloatingMultiSelectBar'
import MusicInfoOnline = LX.Music.MusicInfoOnline

/*
  头部布局常量（占比 / 保底高度 / 封面尺寸 / 简介高度 / 名称上浮量）已抽到
  `components/listDetailHeaderLayout.ts`，与「专辑详情页」共用同一份 ——
  两页是同一套头部结构（渐变 + 封面 + 信息列 + 控制卡），常量必须同源，不要在这里另写一份。
*/

/**
 * 可以显示来源平台标签的歌单来源，与 `lang` 里的 `source_real_*` 文案一一对应 ——
 * 一共 7 个在线平台：kw 酷我音乐 / kg 酷狗音乐 / tx QQ音乐 / wy 网易音乐 /
 * mg 咪咕音乐 / qs 汽水音乐 / bilibili 哔哩哔哩。
 *
 * ⚠️ 直接取品牌色表的键（`SOURCE_BRAND_COLORS`），**不另写一份平台清单** ——
 * 两处各写一份必然会漂移（加了平台漏改一边，标签要么没底色、要么显示不出）。
 * ⚠️ 必须是白名单，不能直接拼 `source_real_${info.source}`：本地歌单的 `source` 是 `local`，
 * 没有对应文案，拼出来会把 `source_real_local` 这个键名当文字显示在界面上。
 */
const SOURCE_TAG_SOURCES: string[] = Object.keys(SOURCE_BRAND_COLORS)

const ListHeader = ({
  detailInfo,
  info,
  onBack,
  showSearchBar,
  searchText,
  isFuzzySearch,
  onToggleSearch,
  onSearchTextChanged,
  onToggleSearchMode,
  onBatchOperate,
  useLocalData,
}: {
  detailInfo: DetailInfo
  info: ListInfoItem
  onBack: () => void
  showSearchBar: boolean
  searchText: string
  isFuzzySearch: boolean
  onToggleSearch: () => void
  onSearchTextChanged: (text: string) => void
  onToggleSearchMode: () => void
  /** 进入多选模式（卡片控制容器的「批量操作」按钮） */
  onBatchOperate: () => void
  /** 本地数据模式（我的列表-链接导入歌单）：控制卡「播放全部」按本地列表 id 播放 */
  useLocalData: boolean
}) => {
  const theme = useTheme()
  const t = useI18n()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const globalBlur = useSettingValue('theme.blur')
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')
  // 背景参数（`playDetail.bgTune`）：2026-09-19 起歌单详情页与播放详情页共用同一套，
  // 由 `GradientBackground` 接管；半屏特有的「末端收敛到页面底色」由组件自己处理（endColor）。
  const bgTune = useBgTune()
  /*
    页面底色 = 主题底 + 少量封面主色（见 `utils/hooks/useDetailPageBaseColor`）。
    头部渐变末端（`endColor`）与列表区底色（root 的 backgroundColor）**共用同一个色** ——
    列表是纯白时头部末端就必须收敛到纯白，否则会露出硬边；而收敛到纯白又会与上方
    仍在渐变的部分形成肉眼可见的割裂。取同一个色同时解决这两件事。
  */
  const pageBaseColor = useDetailPageBaseColor(detailInfo.imgUrl)
  const loggedInUserId = useWyUid()
  const isSubscribed = useIsWyPlaylistSubscribed(info.id)
  /** 横屏：屏高远小于竖屏，头部高度与内部间距都要另算，否则内容会溢出到列表区 */
  const isLandscape = winWidth > winHeight
  /*
    头部高度固定为屏高比例，纯计算值，不依赖任何 onLayout 测量（首帧即终态，不跳动）。
    横屏下额外保底 LANDSCAPE_MIN_HEADER_HEIGHT：按比例算出来的值装不下内容，
    卡片控制容器/搜索栏会溢出到列表区与歌曲行重叠。
    竖屏下保底 PORTRAIT_MIN_HEADER_HEIGHT：小屏机型按比例算出来的值同样装不下内容。
  */
  const headerHeight = getDetailHeaderHeight(winHeight, isLandscape, showSearchBar)

  /** 歌单来源平台名（如「网易音乐」）；本地歌单等没有平台文案的来源为空串，此时不渲染这个标签 */
  const platformName = SOURCE_TAG_SOURCES.includes(info.source)
    ? t(`source_real_${info.source}`)
    : ''

  const isWyCreator = useMemo(() => {
    return (
      info.source === 'wy' &&
      detailInfo.userId &&
      String(detailInfo.userId) === String(loggedInUserId)
    )
  }, [info.source, detailInfo.userId, loggedInUserId])

  /**
   * 是否显示「收藏到在线平台」入口：只有网易云支持（且本人创建的歌单不显示）。
   * ⚠️ 2026-09-17：这个按钮已从歌单名右侧的爱心挪到控制卡右端操作组（`ActionBar` 的 `onSubscribePress`），
   * 它与控制卡的「收藏歌单」不是同一件事 —— 那个收藏到本地「我的列表」，这个是收藏到网易云账号。
   */
  const showSubscribeButton = useMemo(() => {
    return info.source === 'wy' && !isWyCreator
  }, [info.source, isWyCreator])

  /*
    右侧信息列分两套排版，判据 = 「信息够不够丰富」：

    - 有发布者或简介（hasRichInfo）：内容本身就比封面高，让信息列再高出 INFO_RISE，
      多出来的高度全落在最上面的歌单名上 —— 名称浮到封面之上，形成左右不对称的错落。
    - 既无发布者也无私介（只剩歌名 + 播放量）：内容很矮，再把名称顶到封面之上，
      名称和封面之间就会空出一大块，看着割裂。这时不加浮起量、信息列与封面等高，
      内容对封面垂直居中，回到最普通的一列排布。

    ⚠️ 判据只看「有没有发布者/简介」，不看头像 —— 头像取不到时那行还有昵称，不算信息缺失。
  */
  const hasRichInfo = Boolean(detailInfo.author || detailInfo.desc)
  const infoBoxVariantStyle = isLandscape
    ? styles.infoBoxLandscape
    : hasRichInfo
      ? styles.infoBoxPortrait
      : styles.infoBoxPlain

  const toggleSubscribe = useCallback(() => {
    const newSubState = !isSubscribed
    wyApi
      .subPlaylist(String(info.id), newSubState)
      .then(() => {
        toast(newSubState ? '收藏成功' : '取消收藏成功')
        if (newSubState) {
          addWySubscribedPlaylist({
            id: info.id,
            userId: detailInfo.userId as number,
            name: detailInfo.name,
            coverImgUrl: detailInfo.imgUrl || '',
            trackCount: info.total || 0,
          })
        } else {
          removeWySubscribedPlaylist(info.id)
        }
      })
      .catch((err) => {
        toast(`操作失败: ${err.message}`)
      })
  }, [isSubscribed, info, detailInfo])

  return (
    <View style={[styles.container, { height: headerHeight }]}>
      {/* 整块头部铺满真高斯模糊渐变：封面照片透过蒙版形成色调，末端收敛到页面底色（与列表区同色） */}
      <View pointerEvents="none" style={[styles.gradient, { height: headerHeight }]}>
        {detailInfo.imgUrl ? (
          <GradientBackground
            instanceId="songlist-detail"
            pic={detailInfo.imgUrl}
            blur={globalBlur}
            trueGaussian
            height={headerHeight}
            endColor={pageBaseColor}
            tune={bgTune}
            forceRenderScript={forceRenderScript}
          />
        ) : null}
      </View>

      {/* 内容直接叠在渐变上：无卡片、无底色、无边框，与列表一体滚动 */}
      <View
        style={[styles.content, { paddingTop: statusBarHeight + (isLandscape ? 8 : 16), height: headerHeight }]}
        pointerEvents="box-none"
      >
        {/*
          主体信息区：左侧圆角方形封面，右侧信息列。
          只有歌单名上浮到封面之上（顶部块），发布者 / 播放量 / 简介留在封面右侧、贴封面底边（底部块）。
          ⚠️ 歌单名右侧的「搜索歌单中的歌曲」「收藏到在线平台（网易）」都已挪到控制卡的右端操作组
             （ActionBar 的 onSearchPress / onSubscribePress），名称行只剩歌单名本身。
          ⚠️ 歌曲数不再在头部显示 —— 控制卡里已经有「N 首歌曲」，同一业务不写两遍。
        */}
        <View style={styles.mainRow}>
          {/*
            封面列：只剩封面本身，封面位置逐像素不变
            （列内容贴底 `justifyContent:'flex-end'`，列自身又走 mainRow 的 `alignItems:'flex-end'`）。
            ⚠️ 平台标签已挪到右侧信息列的「歌单名上方」（见 infoBox），不再压在封面左上角。
          */}
          <View style={styles.coverColumn}>
            <View style={styles.coverBox}>
              {info.isFavorites ? (
                <View style={styles.favoritesPlaceholder}>
                  <Icon name="love-filled" color="#FF4D6A" size={36} />
                </View>
              ) : (
                <Image
                  nativeID={`${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`}
                  url={detailInfo.imgUrl}
                  style={styles.coverImage}
                />
              )}
            </View>
          </View>
          <View
            style={[styles.infoBox, infoBoxVariantStyle]}
            nativeID={NAV_SHEAR_NATIVE_IDS.songlistDetail_title}
          >
            {/*
              平台标签：放在**歌单名上方**一行（用户 2026-09-17 指定，原先压在封面左上角）。
              样式自带 `alignSelf:'flex-start'`（宽度随内容、与歌单名左对齐）+ `marginBottom:6`，
              infoBox 高度固定，多占的这一行由下方 infoBottom 的弹性吸收。
              ⚠️ 只有 7 个在线平台有文案（`SOURCE_TAG_SOURCES`），本地歌单不渲染这个标签。
            */}
            {!!platformName && (
              <View style={[styles.platformTag, { backgroundColor: SOURCE_BRAND_COLORS[info.source] }]}>
                <Text size={11} color="#FFFFFF" numberOfLines={1}>
                  {platformName}
                </Text>
              </View>
            )}
            {/*
              顶部块：歌单名。仅「有发布者/简介」且竖屏时，信息列比封面高出 INFO_RISE，
              多出的高度全落在这一块上，名称因此整块浮到封面之上（左右不对称）。
              信息不丰富时（信息列与封面等高、内容居中）名称就和封面在同一水平带上，不悬空。
            */}
            <View style={styles.nameRow}>
              <Text style={styles.name} size={22} color={theme['c-font']} numberOfLines={2}>
                {detailInfo.name}
              </Text>
            </View>
            {/*
              底部块：发布者（头像 + 昵称）、播放量、简介 —— 紧接名称下方，跟着名称一起上移，
              不再摊到封面底部（内容自上而下紧凑排列，靠「上」）。
            */}
            <View style={styles.infoBottom}>
              {!!detailInfo.author && (
                <View style={styles.authorRow}>
                  {!!detailInfo.authorAvatar && (
                    <Image url={detailInfo.authorAvatar} style={styles.authorAvatar} />
                  )}
                  <Text
                    style={styles.author}
                    size={14}
                    color={theme['c-font-label']}
                    numberOfLines={1}
                  >
                    {detailInfo.author}
                  </Text>
                </View>
              )}
              {!!detailInfo.playCount && (
                <Text
                  style={styles.playCount}
                  size={12}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                >
                  播放 {detailInfo.playCount}
                </Text>
              )}
              {!!detailInfo.desc && (
                <View style={[styles.descWrapper, isLandscape && styles.descWrapperLandscape]}>
                  {/* 简介跟随主题色（2026-09-21）：原来是灰色的 `c-font-label` */}
                  <Text size={12} color={theme['c-primary']} numberOfLines={3}>
                    {detailInfo.desc}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/*
          底部区：搜索栏（展开时）/ 多选栏 / 控制卡，都位于头部内，随头部一起滚走。
          ⚠️ 这一段与专辑详情页共用同一份实现（`components/ListHeaderBottomArea.tsx`），
          控制卡本体也共用（`components/ListControlPanel.tsx`，经 ActionBar 的 panel 形态进来）。
        */}
        <ListHeaderBottomArea
          isLandscape={isLandscape}
          showSearchBar={showSearchBar}
          searchText={searchText}
          onSearchTextChanged={onSearchTextChanged}
          isFuzzySearch={isFuzzySearch}
          onToggleSearchMode={onToggleSearchMode}
          panel={
            <ActionBar
              variant="panel"
              onBack={onBack}
              hideBack={Boolean(onBack)}
              songCount={Number(detailInfo.total) || 0}
              onBatchOperate={onBatchOperate}
              onSearchPress={onToggleSearch}
              useLocalData={useLocalData}
              // 收藏到在线平台（网易云账号收藏歌单）：不支持在线收藏的平台不传，控制卡里就不出现这个按钮
              onSubscribePress={showSubscribeButton ? toggleSubscribe : undefined}
              isSubscribed={isSubscribed}
            />
          }
        />
      </View>
    </View>
  )
}

export default ({
  info,
  onBack,
  initialScrollToInfo,
  showPlaylistTitle = false,
  playlistTitleFallback = null,
  useLocalData = false,
  localMusics,
}: {
  info: ListInfoItem
  onBack?: () => void
  initialScrollToInfo: MusicInfoOnline | null
  showPlaylistTitle?: boolean
  playlistTitleFallback?: string | null
  /** 本地数据模式（我的列表-收藏歌单）：列表数据来自入口预置的本地副本，挂载与在线变更事件都不发在线请求 */
  useLocalData?: boolean
  /** 本地数据模式：入口提供的本地副本歌曲（本地库变更时由入口实时更新） */
  localMusics?: MusicInfoOnline[]
}) => {
  const musicListRef = useRef<MusicListType>(null)
  const [detailInfo, setDetailInfo] = useState<DetailInfo>({
    name: info.name,
    desc: info.desc || '',
    playCount: info.play_count || '',
    imgUrl: info.img,
    userId: info.userId,
    total: Number(info.total) || 0,
  })
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const playlists = useWySubscribedPlaylists()
  const isInitialMount = useRef(true)
  const loggedInUserId = useWyUid()
  const playerMusicInfo = usePlayerMusicInfo()
  const initialScrollDoneRef = useRef(false)
  const theme = useTheme()
  /*
    整页底色（含列表区）：必须与 ListHeader 传给 `GradientBackground` 的 `endColor`
    取同一个值（同一个 hook 返回同一个色）—— 头部渐变末端收敛到它、列表区铺的也是它，
    交接处才零色差。
  */
  const pageBaseColor = useDetailPageBaseColor(detailInfo.imgUrl)
  const statusBarHeight = useStatusbarHeight()
  // 详情模式：由首页某个导航页以覆盖层方式打开（传了 onBack）。
  // ⚠️ 这里登记的语义已经收窄为「让首页顶栏让开」：横屏打开歌单详情时只保留左侧导航栏，
  // 收掉顶部那条导航/标题栏；首页顶栏在没开详情时照常显示。
  // ⚠️ 横屏侧栏不要跟着让开（Home/Horizontal 的 Aside 现在恒常驻）：旋转时 Home 外壳会整树重建
  // （Vertical ⇄ Horizontal），让开状态会与新树错位 → 曾经的「旋转后侧栏整条消失 + 播放栏错位」。
  // ⚠️ 竖屏也不跟着让开（抽屉锁 / PagerView 禁滑 / 竖屏顶栏隐藏全都不要）：竖屏行为保持不变。
  const isDetailOverlay = Boolean(onBack)

  // 宿主页 id：覆盖层打开时所属的导航页。除顶栏让开外，还供返回处理判定「本组件
  // 当前是否可见」（见下方 onBackPress 的宿主页判定，2026-09-27 跨页返回串扰修复）。
  const overlayNavIdRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    // ⚠️ 必须是 useLayoutEffect（不是 useEffect）：要在覆盖层首帧绘制之前就把首页顶栏隐藏掉。
    // useEffect 跑在首帧之后，会先出现一帧「详情页已经铺开、顶栏还在」并伴随一次整体上移的跳动。
    if (!isDetailOverlay) return
    // key 用打开时的导航页 id：首页各页常驻（PagerView 不回收），
    // 若用全局布尔，某个页里的详情层在切页后仍挂载，会把别的页顶栏也隐藏掉。
    const navId = commonState.navActiveId
    overlayNavIdRef.current = navId
    requestFullscreenDetail(navId)
    return () => {
      releaseFullscreenDetail(navId)
      overlayNavIdRef.current = null
    }
  }, [isDetailOverlay])
  useEffect(() => {
    if (!showPlaylistTitle) return
    setPlaylistTitle(info.name)
    return () => setPlaylistTitle(playlistTitleFallback)
  }, [info.name, playlistTitleFallback, showPlaylistTitle])

  const handleBack = onBack
  const edgeSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          Boolean(handleBack) &&
          gestureState.x0 <= 30 &&
          gestureState.dx > 8 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderRelease: (_event, gestureState) => {
          const shouldExit =
            Boolean(handleBack) &&
            gestureState.dx > 50 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5
          if (shouldExit && handleBack) handleBack()
        },
      }),
    [handleBack, info.id, info.source]
  )

  const refreshList = useCallback(
    (isRefresh = false) => {
      // 排序取证：详情页刷新的**唯一入口**（打开歌单 / 列表更新事件都会走这里）。
      // 触发方（isRefresh=false 打开 / true 强制重拉）与目标歌单必须一起打出来。
      console.log(
        `[歌单加载] 详情页刷新触发 source=${info.source} id=${info.id} isRefresh=${isRefresh}`
      )
      musicListRef.current
        ?.loadList(info.source, info.id, isRefresh)
        .then((detail) => {
          // 排序取证：刷完之后页面将要展示的那份列表（store 里那份）的头 10 首
          // ⚠️ 封面竞态修复（2026-09-24）：歌单歌曲拉完写回时，若本次 loadList 算出的
          // imgUrl 为空（异步封面入口如「我的列表」收藏歌单，info.img 到位晚于本 Promise 结算），
          // 不得用空值覆盖已经存在的真实封面（由下方同步 effect 从 prop info.img 实时补入，
          // 或挂载时 info.img 已就绪）。否则表现就是「打开→加载完→封面没了」，再进一次才有。
          setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
        })
        // ⚠️ 必须接住：`MusicList.loadList` 的 catch 会 `throw err` 继续往上抛，
        //    而这里原先没有 `.catch` ⇒ 变成 unhandled rejection，被 RN 的全局异常处理
        //    记成一条「Non-fatal JS exception」，真实错误反而看不出来。2026-09-19 定位。
        .catch((err) => {
          console.error(
            `[歌单详情页 ✗] refreshList 失败 source=${info.source} id=${info.id} isRefresh=${isRefresh}：name=${
              err?.name
            } message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
        })
    },
    [info.source, info.id]
  )

  useEffect(() => {
    const handleJumpPosition = () => {
      let listId = playerState.playMusicInfo.listId
      if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
      if (listId !== `${info.source}__${info.id}`) return
      const musicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo) {
        musicListRef.current?.scrollToInfo(musicInfo as LX.Music.MusicInfoOnline)
      }
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [info.id, info.source])

  useEffect(() => {
    // 本地数据模式（我的列表-收藏歌单）：列表数据由下方 effect 从入口传入的本地副本喂入，
    // 这里绝不能发在线请求 —— loadList 会用在线数据覆写 store 里的本地副本，
    // 用户手动加入歌单的歌就会「消失」。2026-09-24 修复。
    if (useLocalData) {
      // 诊断：此行出现 = 修复代码已生效且页面走了本地数据模式；不出现 = 构建里没有本次修复
      console.log(
        `[歌单加载] local mode active, skip online fetch source=${info.source} id=${info.id}`
      )
      return
    }
    // ⚠️ 这里必须是 false，不能是 true。
    // refreshList(true) 会强制整表重拉：`getListDetail` 的 isRefresh 只清缓存、
    // 并不减少拉取量，而 getListDetailAll 是「按 30 首一页逐页串行」拉完整张表 ——
    // 4639 首 = 155 页 = 155 次连续 HTTP 往返 ≈ 15~45 秒。
    // 表现就是「进歌单详情页 / 点收藏，一直在加载、永不结束」。2026-09-15 定位。
    refreshList(false)
  }, [refreshList, useLocalData])

  // 本地数据模式：把入口传入的本地副本（含用户手动添加的歌）直接喂给列表，不发任何在线请求。
  // 入口在本地库读取完成 / 本地列表变更（加歌、删歌）时更新 localMusics，这里随之刷新。
  useEffect(() => {
    if (!useLocalData) return
    // 诊断：喂数 effect 触发记录（挂载时空数组一次，本地库读完后带数据再一次）
    console.log(`[歌单加载] local mode feed count=${localMusics?.length ?? 0}`)
    const detail = musicListRef.current?.loadLocalList(localMusics ?? [])
    if (detail) setDetailInfo((prev) => ({ ...detail, imgUrl: detail.imgUrl || prev.imgUrl }))
  }, [useLocalData, localMusics])

  // 本地数据模式：入口异步取回的封面 / 简介晚于列表喂数，实时补进头部（不重拉列表）。
  useEffect(() => {
    if (!useLocalData) return
    setDetailInfo((prev) => ({
      ...prev,
      name: info.name || prev.name,
      desc: info.desc || prev.desc,
      imgUrl: info.img || prev.imgUrl,
    }))
  }, [useLocalData, info])

  // ⚠️ 封面兜底同步（针对「我的列表」收藏歌单等异步取封面的入口）：
  // 这类入口的 info.img 在挂载时是 undefined，等异步 getListDetail 拿到真实封面后才变。
  // 但 refreshList 只在挂载时跑一次（依赖 source/id，封面到达不触发重跑），
  // 所以 loadList 在 info.img=undefined 时就算完、finalImgUrl='' 后不再更新。
  // 这里监听 info.img，一旦入口把真实封面带过来（非空）就实时补进 detailInfo.imgUrl，
  // 不重拉列表；已有真实封面时不覆盖。2026-09-24 修复。
  useEffect(() => {
    if (!info.img) return
    setDetailInfo((prev) => (prev.imgUrl ? prev : { ...prev, imgUrl: info.img as string }))
  }, [info.img])

  useEffect(() => {
    // 本地数据模式：收藏歌单的同步走「我的列表」的更新入口（先拉取成功才覆写本地副本），
    // 在线平台的歌单变更事件不适用于本地副本视图。
    if (useLocalData) return
    // Normalize ID for event matching: strip all known prefixes so different ID formats match
    const normalizeId = (id: string) =>
      id.toString().replace('kg__', '').replace('collection_', '').replace('id_', '')

    const handlePlaylistUpdate = ({
      source,
      listId,
      addedSong,
    }: {
      source: string
      listId: string
      addedSong?: any
    }) => {
      if (info.source === source && normalizeId(info.id) === normalizeId(listId)) {
        if (addedSong) {
          musicListRef.current?.addSongToList(addedSong)
        } else {
          setTimeout(() => {
            refreshList(true)
          }, 100)
        }
      }
    }
    global.app_event.on('playlist_updated', handlePlaylistUpdate)
    return () => {
      global.app_event.off('playlist_updated', handlePlaylistUpdate)
    }
  }, [info.id, info.source, refreshList, useLocalData])


  useEffect(() => {
    const onBackPress = () => {
      // ⚠️ 宿主页判定（2026-09-27）：本组件被搜索页/歌单广场/我的列表/在线列表组等多个
      // 主页 nav 页以覆盖层方式挂载，而主页各 nav 页是 PagerView 常驻、不卸载的 —— 用户
      // 在 A 页打开歌单详情后横滑到 B 页，本 handler 仍注册着且注册时间晚于多数兜底
      // handler（LIFO 先执行），会把 B 页的返回事件抢走（表现为返回操作作用到了另一个
      // 界面的详情上）。打开时已把宿主页 id 记进 overlayNavIdRef（与顶栏让开同一来源），
      // 宿主页不是当前可见页就一律不消费。
      if (overlayNavIdRef.current && commonState.navActiveId !== overlayNavIdRef.current) {
        return false
      }
      const lastScreen = commonState.componentIds[commonState.componentIds.length - 1]

      if (lastScreen && lastScreen.name !== COMPONENT_IDS.home) {
        return false
      }

      // onBack 缺省（如被当作独立屏 push 且未传 onBack）时不消费，交给其它兜底处理，
      // 否则 handleBack is not a function 崩溃（2026-10-03 样式四「我的」页踩中）
      if (!handleBack) return false
      handleBack()
      return true
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => subscription.remove()
  }, [handleBack])

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }
    const updatedPlaylist = playlists.find((p) => String(p.id) === String(info.id))
    if (!updatedPlaylist) {
      return
    }
    if (
      updatedPlaylist.name !== detailInfo.name ||
      (updatedPlaylist.description !== detailInfo.desc && updatedPlaylist.description != null)
    ) {
      setDetailInfo((prev) => ({
        ...prev,
        name: updatedPlaylist.name,
        desc: updatedPlaylist.description || '',
      }))
    }
  }, [playlists, handleBack, info.id, detailInfo.name, detailInfo.desc])

  useEffect(() => {
    if (initialScrollToInfo && detailInfo.total > 0 && !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true
      setTimeout(() => {
        musicListRef.current?.scrollToInfo(initialScrollToInfo)
      }, 300)
    }
  }, [detailInfo.total, initialScrollToInfo])

  const handleToggleSearch = useCallback(() => {
    setShowSearchBar((prev) => {
      if (prev) {
        setSearchText('')
        setIsFuzzySearch(true)
      } else {
        // 头部与列表一体滚动：搜索栏在头部内部，展开前先回到顶部，否则输入框会留在屏幕外
        musicListRef.current?.scrollToTop(false)
      }
      return !prev
    })
  }, [])

  const handleSearchTextChanged = useCallback((text: string) => {
    setSearchText(text)
  }, [])

  const handleToggleSearchMode = useCallback(() => {
    setIsFuzzySearch((prev) => {
      toast(prev ? '精确搜索' : '模糊搜索')
      return !prev
    })
  }, [])

  const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
    setIsMultiSelectMode(isMulti)
    if (!isMulti) {
      setIsSelectAll(false)
      setSelectMode('single')
    }
  }, [])

  const [selectMode, setSelectMode] = useState<'single' | 'range'>('single')
  const [isSelectAll, setIsSelectAll] = useState(false)

  const handleSwitchSelectMode = useCallback((mode: 'single' | 'range') => {
    setSelectMode(mode)
    musicListRef.current?.switchSelectMode(mode)
  }, [])

  const handleSelectAll = useCallback((isAll: boolean) => {
    setIsSelectAll(isAll)
    musicListRef.current?.selectAll(isAll)
  }, [])

  /** List 内部全选状态变化时同步到浮动栏（只更新状态，不重复调用 selectAll） */
  const handleSelectAllStateChange = useCallback((isAll: boolean) => {
    setIsSelectAll(isAll)
  }, [])

  const handleExitSelectMode = useCallback(() => {
    musicListRef.current?.exitMultiSelectMode()
  }, [])

  const handleBatchDownload = useCallback(() => {
    musicListRef.current?.batchDownload()
  }, [])

  /** 卡片控制容器的「批量操作」：进入多选模式（与长按歌曲行同等效果） */
  const handleBatchOperate = useCallback(() => {
    musicListRef.current?.enterMultiSelectMode()
  }, [])

  const ListHeaderComponent = useMemo(
    () => (
      <ListHeader
        detailInfo={detailInfo}
        info={info}
        onBack={handleBack}
        showSearchBar={showSearchBar}
        searchText={searchText}
        isFuzzySearch={isFuzzySearch}
        onToggleSearch={handleToggleSearch}
        onSearchTextChanged={handleSearchTextChanged}
        onToggleSearchMode={handleToggleSearchMode}
        onBatchOperate={handleBatchOperate}
        useLocalData={useLocalData}
      />
    ),
    [
      detailInfo,
      info,
      handleBack,
      showSearchBar,
      searchText,
      isFuzzySearch,
      handleToggleSearch,
      handleSearchTextChanged,
      handleToggleSearchMode,
      handleBatchOperate,
      useLocalData,
    ]
  )

  const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
    setDetailInfo((prev) => ({
      ...prev,
      total: newList.length,
    }))
  }, [])

  return (
    <View
      style={[styles.root, { backgroundColor: pageBaseColor }]}
      {...edgeSwipeResponder.panHandlers}
    >
      <ListInfoContext.Provider value={info}>
        <MusicList
          ref={musicListRef}
          playingId={playerMusicInfo.id}
          componentId={commonState.componentIds[commonState.componentIds.length - 1]?.id}
          isCreator={true}
          searchText={searchText}
          isFuzzySearch={isFuzzySearch}
          useLocalData={useLocalData}
          onListUpdate={handleListUpdate}
          onMultiSelectModeChange={handleMultiSelectModeChange}
          onSelectAllChange={handleSelectAllStateChange}
          hideMultipleModeBar={true}
          ListHeaderComponent={ListHeaderComponent}
        />
      </ListInfoContext.Provider>
      {/*
        返回键：固定浮层，列表怎么滚都在（与歌手详情页一致）。
        只作为覆盖层打开时才有意义 —— 独立屏幕形态下由系统返回键/导航返回。
      */}
      {onBack ? (
        <View
          style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
          pointerEvents="box-none"
        >
          <TouchableOpacity activeOpacity={0.8} onPress={onBack} style={styles.backBtn}>
            {/* 只保留箭头本体（原先外面套了个半透明圆底，按需求去掉圆圈） */}
            <Icon name="chevron-left" color={theme['c-font']} rawSize={getIconSize(26)} />
          </TouchableOpacity>
        </View>
      ) : null}
      <FloatingMultiSelectBar
        visible={isMultiSelectMode}
        selectMode={selectMode}
        isSelectAll={isSelectAll}
        onSwitchMode={handleSwitchSelectMode}
        onSelectAll={handleSelectAll}
        onExitSelectMode={handleExitSelectMode}
        onDownload={handleBatchDownload}
      />
    </View>
  )
}

const styles = createStyle({
  /**
   * 页面根容器：铺主题主背景色（不透明），与歌手详情页一致。
   * 覆盖层形态下若不加底色，首页的全局背景图会从歌曲列表透出来。
   */
  root: {
    flex: 1,
  },
  backButtonWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    paddingLeft: 12,
    paddingBottom: 8,
  },
  backBtn: {
    padding: 4,
  },
  container: {
    width: '100%',
  },
  gradient: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    overflow: 'hidden',
  },
  content: {
    width: '100%',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  mainRow: {
    // 固定头部高度下，主信息行吸收剩余空间，把控制卡稳定推到头部底部；
    // minHeight 保证极端窄屏时封面不被压扁
    flex: 1,
    minHeight: COVER_SIZE,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  /**
   * 封面列：来源平台标签 + 封面，两者作为整体贴 mainRow 底边。
   * ⚠️ 不设固定高度（高度 = 标签 + 间距 + 封面），靠列内 justifyContent:'flex-end' 让封面仍落在最底下，
   * 封面位置因此与「没有标签」时完全一致，标签只是往上借用头部本就存在的上方留白。
   */
  coverColumn: {
    justifyContent: 'flex-end',
  },
  /**
   * 来源平台标签（网易音乐 / QQ音乐 / 酷狗音乐 …）：贴在封面左上角正上方，做成小按钮样式 ——
   * 实色底（各平台品牌色，见 `config/constant.ts` 的 `SOURCE_BRAND_COLORS`）+ 白字，底色在行内给。
   * ⚠️ 底必须是实色：白字落在半透明浅底上会糊成一团，看不出是哪个平台。
   */
  platformTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
  },
  coverBox: {
    width: COVER_SIZE,
    height: COVER_SIZE,
    borderRadius: COVER_RADIUS,
    overflow: 'hidden',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  favoritesPlaceholder: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoBox: {
    flex: 1,
    marginLeft: 14,
    /*
      信息列永远贴封面底边（父级 mainRow 是 alignItems:'flex-end'），内容自上而下紧凑排列。
      左右不对称来自下面三个变体：只有「竖屏 + 信息丰富」时信息列才比封面高出 INFO_RISE。
    */
    justifyContent: 'flex-start',
  },
  /** 竖屏 + 信息丰富（有发布者或简介）：信息列比封面高出 INFO_RISE，这一截就是名称的上浮量 */
  infoBoxPortrait: {
    minHeight: COVER_SIZE + INFO_RISE,
  },
  /** 横屏：竖向空间紧，不加浮起量，名称与封面顶部齐平 */
  infoBoxLandscape: {
    minHeight: COVER_SIZE,
  },
  /**
   * 竖屏 + 信息很贫（既无发布者也无私介，只剩歌名 + 播放量）：信息列与封面等高，内容垂直居中。
   * ⚠️ 这种时候不能加 INFO_RISE：名称会悬到封面之上、下方一片空白，看着割裂。
   */
  infoBoxPlain: {
    minHeight: COVER_SIZE,
    justifyContent: 'center',
  },
  /** 底部块：发布者 + 播放量 + 简介（紧随歌单名下方，不摊到底部） */
  infoBottom: {
    flexShrink: 1,
  },
  /** 歌单名 + 收藏/搜索按钮同一行；名称过长时收缩，按钮始终留在右侧 */
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontWeight: 'bold',
    flexShrink: 1,
  },
  /** 歌单发布者：圆形头像 + 昵称（与目标稿一致，不写「歌单发布者」这类前缀文字） */
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  authorAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    marginRight: 8,
  },
  author: {
    flexShrink: 1,
  },
  /** 播放量：发布者下方。歌曲数已交给底部控制卡，头部不再重复显示 */
  playCount: {
    marginTop: 4,
    flexShrink: 1,
  },
  descWrapper: {
    flexShrink: 1,
    maxHeight: 54,
    marginTop: 6,
  },
  /** 横屏：简介压缩，给底部控制卡/搜索栏让出高度 */
  descWrapperLandscape: {
    maxHeight: LANDSCAPE_DESC_MAX_HEIGHT,
    marginTop: 4,
  },
})
