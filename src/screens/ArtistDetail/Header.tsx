import { memo, useState, useMemo, useRef } from 'react'
import { View, TouchableOpacity, ScrollView, Image } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useBgTune, useSettingValue } from '@/store/setting/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import wyApi from '@/utils/musicSdk/wy/user'
import { useIsWyArtistFollowed } from '@/store/user/hook'
import { addWyFollowedArtist, removeWyFollowedArtist } from '@/store/user/action'
import { type FollowedArtistInfo } from '@/store/user/state'
import SimilarArtistsModal, { type SimilarArtistsModalType } from './SimilarArtistsModal'
import { BorderWidths } from '@/theme'
// ⚠️ 底部区与控制卡都是歌单/专辑页那套共用件，**不要**在本文件另写一份排布
import ListControlPanel from '@/components/ListControlPanel'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'
import { SEARCH_BAR_EXTRA, LANDSCAPE_DESC_MAX_HEIGHT } from '@/components/listDetailHeaderLayout'

/**
 * 歌手头像 / 封面地址：各平台字段名不统一，接口没给图时按 mid 拼 QQ 的 gtimg 地址兜底。
 *
 * ⚠️ 导出给 `ArtistDetail/index.tsx` 用 —— 页面容器底色（`useDetailPageBaseColor`）与
 * 头部渐变必须依据同一张图取色，两处各写一份 fallback 迟早会分叉。
 */
export const getArtistPic = (artist: any): string =>
  artist?.avatar ||
  artist?.cover ||
  artist?.picUrl ||
  artist?.singerPic ||
  (artist?.mid ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${artist.mid}.jpg` : '')

/**
 * 整块头部（封面渐变 + 信息 + Tab）占屏高比例。
 *
 * ⚠️ 这里必须是「固定值」而不是按内容自适应：别名、简介、歌曲数都要等接口返回才齐全，
 * 用内容撑高的话首帧高度和实际高度必然不一致，用户会看到封面先偏低、随后突然抬高。
 * 固定之后 Tab 位置恒定、封面渐变恒定，进页面首帧即终态。
 *
 * 取值约束：要 ≥ 内容自然高度，否则底部的 Tab 会被压出容器；内容偏多时简介区自动收缩。
 *
 * ⚠️ 2026-09-17 由 0.48 收到 0.36：内容（状态栏 + 主信息行 + Tab 栏）总高是固定的，
 * 头部比它高出来的部分全部堆在头像上方（mainRow 为 flex:1，头像贴本行底边），
 * 于是屏越高、顶部那片空白越大（915dp 屏在 0.48 下空出约 130dp）。
 * 收到 0.36 后顶部留白只剩十几 dp，内容整体上提，封面渐变区仍是屏高的三分之一以上。
 *
 * ⚠️ 同日简介从「主信息行下方一整行」挪进右侧信息列：主信息行不再是固定的头像高度，
 * 而是 max(头像, 信息列)，省下来的那一份也归到顶部留白里。
 */
const HEADER_RATIO = 0.36

/**
 * 横屏下的头部最小高度（dp）。
 *
 * ⚠️ 不能只按屏高比例算：横屏的「屏高」很短（常见 360~411dp），0.36 × 411 ≈ 148dp
 * 装不下「主信息行（头像 / 信息列）+ 控制卡区 + Tab 栏」这组内容，超出的部分会溢出到容器之外，
 * 于是 Tab（所有歌曲/所有专辑）和排序（热门/时间）就压到列表第一行上，与该行串行重叠。
 * 头部是随列表一体滚动的，横屏下高一点不影响使用（滚一下就走了），但不能矮到装不下。
 */
const LANDSCAPE_MIN_HEADER_HEIGHT = 260
/**
 * 竖屏下的头部最小高度（dp），防止比例值在小屏 / 大状态栏机型上装不下内容。
 *
 * 内容自然高度 ≈ 状态栏(≤48) + 16 + 主信息行 + 控制卡区(120) + Tab 栏(≈62) + 10，
 * 其中主信息行 = max(头像 110, 右侧信息列 —— 名称 2 行 + 别名 + 统计 + 简介，最长约 175)。
 * 保底取 320（比例值大于它时按比例走，大屏更紧凑，小于它时才用它兜底）。
 *
 * ⚠️ 简介已挪进右侧信息列（2026-09-17，原来单独占一整行），所以主信息行高度变成
 * 「头像高度」与「信息列高度」取大值，不再是不变的值 —— 列超出本行时由列内简介自己收缩（见 mainRow / infoBox）。
 * ⚠️ 两个保底值都**不含**控制卡区 —— 「所有歌曲」Tab 下还要加 PANEL_AREA_*（见下）。
 */
const PORTRAIT_MIN_HEADER_HEIGHT = 320
/* ⚠️ 横屏简介区上限复用共用件里的 `LANDSCAPE_DESC_MAX_HEIGHT`（与歌单/专辑页同一个值），本文件不再另写一份 */
/**
 * 「所有歌曲」Tab 下头部额外多出的控制卡区高度（底部区上边距 + 控制卡本体）。
 *
 * ⚠️ 头部高度是**固定值**（首帧即终态，不能靠内容撑），所以控制卡必须算进这个固定高度里，
 * 否则内容溢出容器、Tab 栏会被压到列表第一行上。
 * 竖屏 = 底部区上边距 10 + 双排控制卡 110（内边距 12×2 + 播放按钮 44 + 行距 12 + 操作行 30）；
 * 横屏 = 底部区上边距 8 + 单排控制卡 68（内边距 12×2 + 播放按钮 44）。
 * 展开搜索栏时另加 SEARCH_BAR_EXTRA。
 *
 * ⚠️「所有专辑」Tab 没有对应操作，底部区整个不渲染，这两块高度也就不加。
 */
const PANEL_AREA_PORTRAIT = 120
const PANEL_AREA_LANDSCAPE = 76

/** 左下角清晰头像尺寸（圆角方形） */
const AVATAR_SIZE = 110
const AVATAR_RADIUS = 12

interface Props {
  artist: any
  componentId: string
  activeTab: 'songs' | 'albums'
  source?: string
  /**
   * `list` 只在「歌手接口没给总曲库数」时用于兜底（详见控制卡处的注释）；
   * 正常情况下控制卡显示的是 `artist` 的总数，不是这里的已加载条数。
   */
  songs: { sort: string; list?: any[] }
  albumViewMode: 'grid' | 'list'
  onTabChange: (tab: 'songs' | 'albums') => void
  onSortChange: (sort: 'hot' | 'time') => void
  onAlbumViewModeChange: (mode: 'grid' | 'list') => void
  /** 控制卡「播放全部」 */
  onPlayAll: () => void
  /**
   * 控制卡「批量操作」：进入多选模式。
   * ⚠️ 可选：「所有专辑」Tab 的列表没有多选能力，不传 → 控制卡不渲染这个按钮
   * （`ListControlPanel` 本来就把它当可选，不传即不渲染）。
   */
  onBatchOperate?: () => void
  /** 控制卡的搜索按钮：展开 / 收起搜索栏 */
  onToggleSearch: () => void
  showSearchBar: boolean
  searchText: string
  onSearchTextChanged: (text: string) => void
  isFuzzySearch: boolean
  onToggleSearchMode: () => void
}

export default memo(({
  artist,
  componentId,
  activeTab,
  source,
  songs,
  albumViewMode,
  onTabChange,
  onSortChange,
  onAlbumViewModeChange,
  onPlayAll,
  onBatchOperate,
  onToggleSearch,
  showSearchBar,
  searchText,
  onSearchTextChanged,
  isFuzzySearch,
  onToggleSearchMode,
}: Props) => {
  const theme = useTheme()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const statusBarHeight = useStatusbarHeight()
  const globalBlur = useSettingValue('theme.blur')
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')
  /*
    背景参数（`playDetail.bgTune`）：与歌单 / 专辑 / 播放详情页共用同一套，由
    `GradientBackground` 接管；半屏特有的「末端收敛到页面底色」由组件自己处理（endColor）。
  */
  const bgTune = useBgTune()
  const similarArtistsModalRef = useRef<SimilarArtistsModalType>(null)
  const [isDescExpanded, setDescExpanded] = useState(false)
  const isFollowed = useIsWyArtistFollowed(artist?.id)
  /** 横屏：屏高远小于竖屏，头部高度与内部间距都要另算，否则内容会溢出到列表区 */
  const isLandscape = winWidth > winHeight
  /*
    整块头部高度固定为屏高比例，纯计算得出，不依赖任何 onLayout 测量。
    窗口尺寸走 useWindowSize（首帧即真实值），所以首帧渲染出来就是最终位置，不存在重算跳动。
    横屏下额外保底 LANDSCAPE_MIN_HEADER_HEIGHT：按比例算出来的值装不下内容，会让 Tab 栏压到列表上。
    竖屏下保底 PORTRAIT_MIN_HEADER_HEIGHT：小屏机型按比例算出来的值同样装不下内容。

    ⚠️ 两个 Tab 都有控制卡区（以及展开时的搜索栏）—— 这块内容同样在这个固定高度里，
    漏加会把 Tab 栏挤出容器、压到列表第一行上。
    ⚠️ 2026-09-17：「所有专辑」Tab 原来整块底部区都不渲染（这里按 activeTab 判空），
    导致那个 Tab 既没有控制卡也没有搜索栏、头部还比歌曲 Tab 矮一截。现在两个 Tab 一视同仁，
    卡片本体与高度完全一致，只有计数文案与按钮组合不同（见下面的 panel）。
  */
  const panelArea =
    (isLandscape ? PANEL_AREA_LANDSCAPE : PANEL_AREA_PORTRAIT) +
    (showSearchBar ? SEARCH_BAR_EXTRA : 0)
  const headerHeight = Math.max(
    Math.round(winHeight * HEADER_RATIO),
    (isLandscape ? LANDSCAPE_MIN_HEADER_HEIGHT : PORTRAIT_MIN_HEADER_HEIGHT) + panelArea
  )

  const artistName = artist?.name || ''
  const artistAlias = artist?.alias?.length ? artist.alias[0] : ''
  const description = artist?.briefDesc || ''
  /*
    歌曲数 / 专辑数：各平台字段名不统一。
    实测网易本项目在用的两个 artist 接口（artist/head/info/get、api/artist/:id）
    返回的都是 musicSize / albumSize，全文没有 songNum；
    而 QQ 音乐、酷狗的 SDK 已统一映射成 songNum / albumSize。
    在读取处归一化，既覆盖新数据也能兼容缓存里存的旧结构。
  */
  const songCount = artist?.songNum ?? artist?.musicSize ?? 0
  const albumCount = artist?.albumSize ?? 0
  const artistPic = getArtistPic(artist)
  /*
    页面底色 = 主题底 + 少量封面主色。头部渐变末端收敛到它，
    `PageContent` 的内容层底色也取同一个值（见 index.tsx 的 contentBackgroundColor）——
    两者必须是同一个色，否则头部与列表交界处会露出色差硬边。
  */
  const pageBaseColor = useDetailPageBaseColor(artistPic)

  const toggleFollow = () => {
    if (!artist?.name) {
      toast('正在加载歌手信息，请稍后...')
      return
    }
    const newFollowState = !isFollowed
    wyApi.followSinger(String(artist?.id), newFollowState).then(() => {
      toast(newFollowState ? '关注成功' : '取消关注成功')
      if (newFollowState) {
        const artistInfoForStore: FollowedArtistInfo = {
          id: artist?.id,
          name: artist?.name,
          alias: artist?.alias || null,
          albumSize: artist?.albumSize,
          picUrl: artist?.avatar,
          img1v1Url: artist?.avatar,
        }
        addWyFollowedArtist(artistInfoForStore)
      } else {
        removeWyFollowedArtist(artist?.id)
      }
    }).catch((err: any) => {
      toast(`操作失败: ${err.message}`)
    })
  }

  const truncatedDesc = useMemo(() => {
    if (!isDescExpanded && description.length > 75) {
      return description.substring(0, 75) + '...'
    }
    return description
  }, [description, isDescExpanded])

  /*
    封面渐变铺满整块头部（与头部等高），末端就是完全不透明的页面底色，和下方列表背景天然同色。
    照片挂在渐变容器内、容器 overflow:hidden，所以照片最多被裁在头部底边，
    而头部底边处渐变已收敛成 1.0 不透明的页面底色 —— 裁断边缘被盖死，不会露出直线。
  */
  const gradientHeight = headerHeight

  return (
    <View style={styles.container}>
      {/* 封面渐变铺满整块头部：照片透过蒙版形成色调，末端收敛到页面底色（与列表区同色） */}
      <View
        pointerEvents="none"
        style={[styles.gradient, { height: gradientHeight }]}
      >
        {artistPic ? (
          <GradientBackground
            instanceId="artist-detail"
            pic={artistPic}
            blur={globalBlur}
            trueGaussian
            height={gradientHeight}
            endColor={pageBaseColor}
            tune={bgTune}
            forceRenderScript={forceRenderScript}
          />
        ) : null}
      </View>

      {/* 内容直接叠在渐变上：无卡片、无底色、无圆角，随列表一起滚动 */}
      <View
        style={[styles.content, {
          paddingTop: statusBarHeight + (isLandscape ? 8 : 16),
          height: headerHeight,
        }]}
        pointerEvents="box-none"
      >
        {/*
          主体信息区（左右排布，与歌单 / 专辑详情页同一套）：
          左侧圆角方形头像，右侧一列自下而上为：简介 → 歌曲数·专辑数·相似歌手 → 别名 → 歌手名（+关注）。
          简介在列的最下面（贴头像底边），列高于头像时歌手名浮到头像之上。
          ⚠️ 简介**不再**单独占一整行放在头像下方（2026-09-17 用户要求改成与歌单页一致的左右排布）。
        */}
        <View style={styles.mainRow}>
          {artistPic ? (
            <View style={styles.avatarBox}>
              <Image source={{ uri: artistPic }} resizeMode="cover" style={styles.avatarImage} />
            </View>
          ) : null}

          <View style={styles.infoBox}>
            {/* 歌手名与关注按钮同一行：按钮固定在名称右侧（仅网易云有该接口） */}
            <View style={styles.nameRow}>
              <Text style={styles.name} size={24} color={theme['c-font']} numberOfLines={2}>
                {artistName}
              </Text>
              {artist?.source !== 'tx' && artist?.source !== 'kg' && (
                <TouchableOpacity style={styles.followButton} onPress={toggleFollow}>
                  <Icon name={isFollowed ? 'love-filled' : 'love'} color={isFollowed ? theme['c-liked'] : theme['c-font']} size={16} />
                  <Text size={12} color={theme['c-font']} style={{ marginLeft: 4 }}>
                    {isFollowed ? '已关注' : '关注'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            {!!artistAlias && (
              <Text style={styles.alias} size={13} color={theme['c-font-label']} numberOfLines={1}>
                {artistAlias}
              </Text>
            )}

            <View style={styles.statsRow}>
              {songCount > 0 && (
                <Text size={12} color={theme['c-font-label']}>歌曲 {songCount}</Text>
              )}
              {albumCount > 0 && (
                <Text size={12} color={theme['c-font-label']} style={{ marginLeft: 10 }}>专辑 {albumCount}</Text>
              )}
              {artist?.source !== 'kg' && (
                <TouchableOpacity
                  activeOpacity={0.82}
                  style={styles.similarInline}
                  onPress={() => similarArtistsModalRef.current?.show({ id: artist?.mid || artist?.id, name: artistName, source: artist?.source })}
                >
                  <Text size={12} color={theme['c-font']} numberOfLines={1}>相似歌手</Text>
                  <Icon name="chevron-right" color={theme['c-font-label']} size={12} />
                </TouchableOpacity>
              )}
            </View>

            {/* 简介跟着信息列走：与歌单/专辑页一致，放在头像右侧那一列里，不再单独占一整行（原来是上下排布） */}
            {!!description && (
              <View style={[styles.descWrapper, isLandscape && styles.descWrapperLandscape]}>
                <ScrollView nestedScrollEnabled={true}>
                  <TouchableOpacity activeOpacity={0.8} onPress={() => setDescExpanded(!isDescExpanded)}>
                    {/* 简介跟随主题色（2026-09-21）：原来是灰色的 `c-font-label` */}
                    <Text size={12} color={theme['c-primary']}>
                      {truncatedDesc}
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            )}
          </View>
        </View>

        {/*
          底部区（**两个 Tab 都有**）：搜索栏（展开时）/ 多选栏（多选模式时）/ 控制卡。
          ⚠️ 底部区与控制卡都是歌单/专辑页那套共用件，排布只有一份，这里只做接线。
          ⚠️ 2026-09-17：「所有专辑」Tab 原来整块不渲染（用户报「那个界面连个播放控制栏都没有」），
          现在两个 Tab 都渲染同一张卡，只换计数文案与按钮组合：
            - 所有歌曲：播放全部（当前显示歌曲）+ N 首歌曲 + 批量操作 + 搜索
            - 所有专辑：播放全部（该歌手全部歌曲）+ N 张专辑 + 搜索（专辑列表没有多选能力，故不传批量操作）
        */}
        <ListHeaderBottomArea
          isLandscape={isLandscape}
          /* 专辑 Tab 的搜索只按专辑名过滤，占位文案必须跟着换，否则会让人以为能搜歌曲 */
          searchPlaceholder={activeTab === 'albums' ? '搜索专辑名称...' : undefined}
          showSearchBar={showSearchBar}
          searchText={searchText}
          onSearchTextChanged={onSearchTextChanged}
          isFuzzySearch={isFuzzySearch}
          onToggleSearchMode={onToggleSearchMode}
          /*
            ⚠️ 多选相关 props 一律不传（并行改动已把多选栏从头部挪到页面底部的浮动栏 `FloatingMultiSelectBar`）：
            头部随列表滚走，多选控件留在头部里会在滚动后点不到，所以这个页面不再用头部内的多选栏。
            `ListHeaderBottomArea` 的多选分支本身保留（歌单 / 专辑详情页仍在用）。
          */
          panel={
            activeTab === 'songs' ? (
              <ListControlPanel
                /*
                  ⚠️ 必须是「歌手总曲库数」而不是已加载条数：
                  歌手页歌曲是**分页拉取**的（首屏只拉一页，下拉才继续涨），
                  用 `songs.list.length` 会显示成 200 这类中间值 —— 与上方 statsRow 的「歌曲 1012」自相矛盾（用户 2026-09-17 报的 bug）。
                  专辑页同位置传的是 `detailInfo.total`（一次拉全量），语义一致。
                  歌手接口没给总数时（songCount 为 0）才退回已加载条数兜底。
                */
                songCount={songCount > 0 ? songCount : (songs.list?.length ?? 0)}
                onPlayAll={onPlayAll}
                onBatchOperate={onBatchOperate}
                onSearchPress={onToggleSearch}
              />
            ) : (
              /*
                「所有专辑」Tab：播放全部由页面传入（= 播放该歌手的全部歌曲）。
                ⚠️ 计数取 `albumCount`（歌手总专辑数，与上方 statsRow 的「专辑 112」同源），
                不是已加载的 `albums.list.length` —— 专辑也是分页拉取，用已加载条数会显示成中间值。
                ⚠️ 不传 onBatchOperate：专辑列表没有多选能力，传了就是个点不动的按钮。
              */
              <ListControlPanel
                countText={albumCount > 0 ? `${albumCount} 张专辑` : undefined}
                onPlayAll={onPlayAll}
                onSearchPress={onToggleSearch}
              />
            )
          }
        />

        {/* Tab 栏：作为整块头部的一部分，随头部一起滚动（界面一体） */}
        <View style={[styles.tabsArea, isLandscape && styles.tabsAreaLandscape]} pointerEvents="auto">
          <View style={styles.tabsRow}>
            <View style={styles.tabs}>
              <TouchableOpacity style={styles.tab} onPress={() => onTabChange('songs')}>
                <Text
                  style={[styles.tabText, { borderBottomColor: activeTab === 'songs' ? theme['c-primary-font-active'] : 'transparent' }]}
                  color={activeTab === 'songs' ? theme['c-primary-font'] : theme['c-font']}
                >
                  所有歌曲
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.tab} onPress={() => onTabChange('albums')}>
                <Text
                  style={[styles.tabText, { borderBottomColor: activeTab === 'albums' ? theme['c-primary-font-active'] : 'transparent' }]}
                  color={activeTab === 'albums' ? theme['c-primary-font'] : theme['c-font']}
                >
                  所有专辑
                </Text>
              </TouchableOpacity>
            </View>
            {activeTab === 'songs' && source !== 'tx' && source !== 'kg' && (
              <View style={styles.sorts}>
                <TouchableOpacity onPress={() => onSortChange('hot')} style={styles.sortBtn}>
                  <Text
                    style={[styles.tabText, { borderBottomColor: songs.sort === 'hot' ? theme['c-primary-font-active'] : 'transparent' }]}
                    color={songs.sort === 'hot' ? theme['c-primary-font'] : theme['c-font']}
                  >
                    热门
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => onSortChange('time')} style={styles.sortBtn}>
                  <Text
                    style={[styles.tabText, { borderBottomColor: songs.sort === 'time' ? theme['c-primary-font-active'] : 'transparent' }]}
                    color={songs.sort === 'time' ? theme['c-primary-font'] : theme['c-font']}
                  >
                    时间
                  </Text>
                </TouchableOpacity>
              </View>
            )}
            {activeTab === 'albums' && (
              <View style={styles.viewModeContainer}>
                <TouchableOpacity style={styles.viewModeBtn} onPress={() => onAlbumViewModeChange('grid')}>
                  <Icon name="album" color={albumViewMode === 'grid' ? theme['c-primary-font-active'] : theme['c-font']} size={18} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.viewModeBtn} onPress={() => onAlbumViewModeChange('list')}>
                  <Icon name="menu" color={albumViewMode === 'list' ? theme['c-primary-font-active'] : theme['c-font']} size={18} />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>

      <SimilarArtistsModal ref={similarArtistsModalRef} componentId={componentId} />
    </View>
  )
})

const styles = createStyle({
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
    /*
      主信息行吸收剩余空间（flex:1），把控制卡 / Tab 栏稳定推到头部底部。
      竖屏下这一行的可用高度 ≈ 头部高度 − 状态栏 − 控制卡区 − Tab 栏（常见约 184dp）。

      ⚠️ 交叉轴必须 'stretch'（原来是 'flex-end'）：
      简介挪进右侧信息列后，信息列的内容高度会随简介长短变化（最长 ≈ 名称 2 行 + 别名 + 统计 + 简介 80 + 间距）。
      如果仍用 'flex-end'，信息列的高度恒等于自身内容高度，**一旦超出本行高度就会往上溢出**（
      因为交叉轴不会收缩，flexShrink 只作用在主轴），名称会被顶出内容区、压到状态栏上。
      改成 stretch 后信息列被撑满本行高度，列内最后一项（简介，唯一带 flexShrink 的项）自动吸收差额 ——
      空间够就完整显示，不够就收缩，名称 / 别名 / 统计永远完整。
      ⚠️ stretch 对**已有确定交叉轴尺寸**的子项会退化成 'flex-start'：不会把它拉变形，但会把它顶到本行**顶部**。
      所以头像必须自己声明 alignSelf:'flex-end' 才能继续贴本行底边 —— 否则 mainRow 被 flex:1 撑到约 184dp，
      头像只有 110dp，会整体上飞 70 多 dp（2026-09-17 用户报的「封面起飞」）。
    */
    flex: 1,
    minHeight: AVATAR_SIZE,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  avatarBox: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_RADIUS,
    overflow: 'hidden',
    /*
      交叉轴上单独指定贴底。父级 mainRow 是 alignItems:'stretch'（为了让信息列吸收高度、简介能收缩），
      而 stretch 对本项这种已定高度的子项会退化成 flex-start → 头像飞到本行顶部。
      这里显式纠回底边，头像位置与改 stretch 之前完全一致。
    */
    alignSelf: 'flex-end',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  infoBox: {
    flex: 1,
    marginLeft: 14,
    /*
      右侧信息列：歌手名 / 别名 / 歌曲数·专辑数·相似歌手 / 简介，全部在这一列里（与歌单、专辑页同一套左右排布），
      内容整体靠底（贴头像底边），多出来的高度落在最上面的歌手名上（名称可能浮到头像之上）。

      ⚠️ 留空算法：本列**不设最小高度**，高度由父级 stretch 给足，内容靠底排列，所以
      「有简介」时简介占最下面那一块、「没简介」时统计行就是最底一行 —— 任何情况下列内都不会留出空洞，
      列短于头像时多出来的空间全部归到头部上方（固定头部高度方案的固有代价）。
    */
    justifyContent: 'flex-end',
  },
  /** 歌手名 + 关注按钮同一行；名称过长时收缩，按钮始终留在右侧 */
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontWeight: 'bold',
    flexShrink: 1,
  },
  alias: {
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    flexWrap: 'wrap',
  },
  similarInline: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 10,
  },
  /**
   * 简介区（信息列的最后一项，贴头像底边）。
   * ⚠️ `flexShrink: 1` 是这套排版的关键：信息列被父级 stretch 撑满整行后，
   * 列内只有这一项会收缩 —— 空间够就按 `maxHeight` 完整显示，不够就自动让位给名称/别名/统计，
   * 所以「名称 2 行 + 长简介」这种组合也不会把内容顶出头部。
   */
  descWrapper: {
    flexShrink: 1,
    maxHeight: 80,
    marginTop: 12,
  },
  /** 横屏：简介压缩，给底部 Tab 栏让出高度（上限与歌单/专辑页共用同一个常量） */
  descWrapperLandscape: {
    maxHeight: LANDSCAPE_DESC_MAX_HEIGHT,
    marginTop: 8,
  },
  followButton: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    /** 位于歌手名右侧，与名称保持间距 */
    marginLeft: 10,
  },
  tabsArea: {
    marginTop: 14,
    paddingTop: 4,
    paddingBottom: 0,
  },
  /** 横屏：收紧 Tab 区上边距，整体高度控制在头部容器内 */
  tabsAreaLandscape: {
    marginTop: 8,
  },
  tabsRow: {
    paddingHorizontal: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tabs: {
    flexDirection: 'row',
  },
  tab: {
    paddingVertical: 10,
    paddingRight: 15,
  },
  viewModeContainer: {
    flexDirection: 'row',
  },
  viewModeBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  sorts: {
    flexDirection: 'row',
  },
  sortBtn: {
    paddingVertical: 10,
    paddingLeft: 15,
  },
  tabText: {
    paddingBottom: 3,
    borderBottomWidth: BorderWidths.normal3,
  },
})
