import { memo, useMemo, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import ImagePreviewModal from '@/components/common/ImagePreviewModal'
import Text from '@/components/common/Text'
import ListControlPanel from '@/components/ListControlPanel'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import { createStyle } from '@/utils/tools'
import { dateFormat } from '@/utils/common'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { useBgTune, useSettingValue } from '@/store/setting/hook'
import { navigations } from '@/navigation'
import {
  COVER_RADIUS,
  COVER_SIZE,
  LANDSCAPE_DESC_MAX_HEIGHT,
  getDetailHeaderHeight,
} from '@/components/listDetailHeaderLayout'

/**
 * 专辑歌手项。
 * ⚠️ 带 id/mid 的可点击进歌手详情；只有名字的（如酷狗专辑接口只给 `author_name` 字符串）不可点击。
 */
export interface AlbumArtistItem {
  id?: string | number
  mid?: string
  name: string
  picUrl?: string
}

/**
 * 专辑详情页头部要展示的信息。
 * ⚠️ 三平台字段差异由**页面**归一化到这里（网易 `picUrl/description`、QQ `picUrl`（无简介）、
 * 酷狗 `img/desc/author`），头部只认这一份结构，内部不再做字段兜底。
 */
export interface AlbumDetailInfo {
  name: string
  picUrl?: string
  /** 发行时间：QQ 是日期串、网易是时间戳、酷狗没有 */
  publishTime?: string | number
  desc?: string
  /** 歌曲数（取接口返回的全量列表长度优先） */
  total: number
  artists: AlbumArtistItem[]
  source: string
}

interface Props {
  detailInfo: AlbumDetailInfo
  /** 当前屏幕 id：点歌手名要推歌手详情，必须从这里起推 */
  componentId: string
  /**
   * 收藏模式。
   * - `online`：收藏到专辑所属的在线账号（目前只有网易云、QQ 支持专辑收藏）
   * - `local`：平台不支持在线收藏专辑 → 收藏到本地「我的列表」（与收藏普通歌单同一套逻辑）
   */
  collectMode: 'online' | 'local'
  /** 本地收藏态（仅 local 模式使用） */
  isCollected: boolean
  /** 本地收藏按钮文案（仅 local 模式使用） */
  collectLabel: string
  onCollect: () => void
  /** 在线收藏回调（仅 online 模式由页面传入，不传则不渲染在线收藏按钮） */
  onSubscribePress?: () => void
  isSubscribed?: boolean
  showSearchBar: boolean
  searchText: string
  isFuzzySearch: boolean
  onToggleSearch: () => void
  onSearchTextChanged: (text: string) => void
  onToggleSearchMode: () => void
  isMultiSelectMode: boolean
  selectMode: 'single' | 'range'
  onSwitchSelectMode: (mode: 'single' | 'range') => void
  onSelectAll: (isAll: boolean) => void
  onExitSelectMode: () => void
  onBatchDownload: () => void
  /** 进入多选模式（控制卡的「批量操作」按钮） */
  onBatchOperate: () => void
  isSelectAll: boolean
  /** 播放全部 */
  onPlayAll: () => void
}

/**
 * 专辑详情页头部（随列表一体滚动的第一项）。
 *
 * 结构与「歌单详情页」同款：整块真高斯渐变 + 左下 130 圆角方封面 + 右侧信息列
 * （专辑名 / 歌手 / 发行时间 / 简介）+ 底部控制卡（`ListControlPanel`）。
 * ⚠️ 底部区与控制卡本体都是共用组件（`components/ListHeaderBottomArea.tsx` + `components/ListControlPanel.tsx`），
 * 排布只有那一份，本文件只负责专辑侧的接线与信息列排版。
 */
export default memo(
  ({
    detailInfo,
    componentId,
    collectMode,
    isCollected,
    collectLabel,
    onCollect,
    onSubscribePress,
    isSubscribed,
    showSearchBar,
    searchText,
    isFuzzySearch,
    onToggleSearch,
    onSearchTextChanged,
    onToggleSearchMode,
    isMultiSelectMode,
    selectMode,
    onSwitchSelectMode,
    onSelectAll,
    onExitSelectMode,
    onBatchDownload,
    onBatchOperate,
    isSelectAll,
    onPlayAll,
  }: Props) => {
    const theme = useTheme()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()
    const globalBlur = useSettingValue('theme.blur')
    const forceRenderScript = useSettingValue('playDetail.forceRenderScript')
    /*
      背景参数（`playDetail.bgTune`）：与歌单 / 歌手 / 播放详情页共用同一套，由
      `GradientBackground` 接管；半屏特有的「末端收敛到页面底色」由组件自己处理（endColor）。
    */
    const bgTune = useBgTune()
    /*
      页面底色 = 主题底 + 少量封面主色。头部渐变末端收敛到它，
      `PageContent` 的内容层底色也取同一个值（见 index.tsx 的 contentBackgroundColor）——
      两者必须是同一个色，否则头部与列表交界处会露出色差硬边。
    */
    const pageBaseColor = useDetailPageBaseColor(detailInfo.picUrl)
    const [isPreviewVisible, setPreviewVisible] = useState(false)

    /** 横屏：屏高远小于竖屏，头部高度与内部间距都要另算，否则内容会溢出到列表区 */
    const isLandscape = winWidth > winHeight
    /** 头部高度与歌单详情页同源算法（固定比例 + 方向保底），首帧即终态，不跳动 */
    const headerHeight = getDetailHeaderHeight(winHeight, isLandscape, showSearchBar)

    const handleArtistPress = (artist: AlbumArtistItem) => {
      if (!artist.id && !artist.mid) return
      navigations.pushArtistDetailScreen(componentId, {
        id: String(artist.id || artist.mid),
        mid: artist.mid ? String(artist.mid) : undefined,
        name: artist.name,
        picUrl: artist.picUrl,
        source: detailInfo.source,
      })
    }

    /**
     * 歌手行：名字之间用 ' / ' 分隔，可点的带下划线。
     * ⚠️ 专辑接口只给「歌手名」没给 id 时（酷狗）整行退化为纯文本，不要假装能点。
     */
    const artistsNode = useMemo(() => {
      const artists = detailInfo.artists.filter((a) => a.name)
      if (!artists.length) return null
      return (
        <View style={styles.artistRow}>
          {artists.map((artist, index) => {
            const clickable = Boolean(artist.id || artist.mid)
            const label = `${artist.name}${index < artists.length - 1 ? ' / ' : ''}`
            return clickable ? (
              <TouchableOpacity
                key={`${artist.id ?? artist.mid ?? artist.name}_${index}`}
                onPress={() => handleArtistPress(artist)}
              >
                <Text
                  style={styles.artistNameClickable}
                  size={14}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text
                key={`${artist.name}_${index}`}
                size={14}
                color={theme['c-font-label']}
                numberOfLines={1}
              >
                {label}
              </Text>
            )
          })}
        </View>
      )
    }, [detailInfo.artists, detailInfo.source, componentId, theme])

    /** 发行时间：QQ 是日期串，网易是时间戳，两者都交给 dateFormat 归一；取不到就不渲染这一行 */
    const publishText = useMemo(() => {
      const raw = detailInfo.publishTime
      if (!raw) return ''
      return dateFormat(raw, 'Y.M.D') || String(raw)
    }, [detailInfo.publishTime])

    /*
      信息列排版：与「歌手详情页」同款 —— 自然高度 + 底边贴封面底边（父级 mainRow 是 flex-end）。

      ⚠️ 专辑页**不做**歌单页那套「名称上浮」（信息列 minHeight = 封面 + INFO_RISE）：
      专辑接口给的字段本来就少（很多专辑没简介、酷狗连发行时间都没有），
      预留浮起量会在「专辑名 / 歌手 / 发行时间」下面空出一大段（看着像没加载完）。
      自然高度下，内容正好落在封面右侧、底边与封面齐平的那一片区域里，多出来的空间归到头部上方的留白，
      而不是在信息列内部形成固定空档。

      ⚠️ 歌曲数不在头部显示 —— 控制卡里已经有「N 首歌曲」，同一业务不写两遍（与歌单详情页一致）。
    */

    return (
      <View style={[styles.container, { height: headerHeight }]}>
        {/* 整块头部铺满真高斯模糊渐变：专辑封面透过蒙版形成色调，末端收敛成完全不透明的页面底色 */}
        <View pointerEvents="none" style={[styles.gradient, { height: headerHeight }]}>
          {detailInfo.picUrl ? (
            <GradientBackground
              instanceId="album-detail"
              pic={detailInfo.picUrl}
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
          style={[
            styles.content,
            { paddingTop: statusBarHeight + (isLandscape ? 8 : 16), height: headerHeight },
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.mainRow}>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={!detailInfo.picUrl}
              onPress={() => setPreviewVisible(true)}
              style={styles.coverBox}
            >
              <Image url={detailInfo.picUrl} style={styles.coverImage} />
            </TouchableOpacity>
            <View style={styles.infoBox}>
              <View style={styles.nameRow}>
                <Text style={styles.name} size={22} color={theme['c-font']} numberOfLines={2}>
                  {detailInfo.name}
                </Text>
              </View>
              <View style={styles.infoBottom}>
                {artistsNode}
                {!!publishText && (
                  <Text
                    style={styles.metaText}
                    size={12}
                    color={theme['c-font-label']}
                    numberOfLines={1}
                  >
                    {publishText}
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
            底部区：搜索栏（展开时）/ 多选栏 / 控制卡，都在头部内，随头部一起滚走。
            ⚠️ 与歌单详情页共用同一份实现；控制卡本体也是共用的 `ListControlPanel`。
          */}
          <ListHeaderBottomArea
            isLandscape={isLandscape}
            showSearchBar={showSearchBar}
            searchText={searchText}
            onSearchTextChanged={onSearchTextChanged}
            isFuzzySearch={isFuzzySearch}
            onToggleSearchMode={onToggleSearchMode}
            isMultiSelectMode={isMultiSelectMode}
            selectMode={selectMode}
            onSwitchSelectMode={onSwitchSelectMode}
            isSelectAll={isSelectAll}
            onSelectAll={onSelectAll}
            onExitSelectMode={onExitSelectMode}
            onBatchDownload={onBatchDownload}
            panel={
              <ListControlPanel
                songCount={detailInfo.total}
                onPlayAll={onPlayAll}
                onBatchOperate={onBatchOperate}
                onSearchPress={onToggleSearch}
                // 本地收藏 / 在线收藏二选一：平台支持在线收藏专辑时走在线，否则退化为本地「我的列表」收藏
                onCollect={collectMode === 'local' ? onCollect : undefined}
                collectLabel={collectLabel}
                isCollected={isCollected}
                onSubscribePress={collectMode === 'online' ? onSubscribePress : undefined}
                isSubscribed={isSubscribed}
              />
            }
          />
        </View>

        <ImagePreviewModal
          visible={isPreviewVisible}
          url={detailInfo.picUrl}
          name={detailInfo.name || 'album'}
          onClose={() => setPreviewVisible(false)}
        />
      </View>
    )
  }
)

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
    // 固定头部高度下，主信息行吸收剩余空间，把控制卡稳定推到头部底部；
    // minHeight 保证极端窄屏时封面不被压扁
    flex: 1,
    minHeight: COVER_SIZE,
    flexDirection: 'row',
    alignItems: 'flex-end',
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
  infoBox: {
    flex: 1,
    marginLeft: 14,
    /*
      不设最小高度：高度 = 内容自然高度，整列底边与封面底边齐平（父级 mainRow 是 alignItems:'flex-end'）。
      内容多（歌手 + 发行时间 + 简介）就往上长；内容少就只占封面右下这一小块 ——
      任何情况下都不会在信息列内部留出固定空档（与歌手详情页同一套排布）。
    */
    justifyContent: 'flex-end',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontWeight: 'bold',
    flexShrink: 1,
  },
  /** 底部块：歌手 + 发行时间 + 简介（紧随专辑名下方） */
  infoBottom: {
    flexShrink: 1,
  },
  artistRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  /** 可点击歌手名：下划线提示可点，与需求稿一致 */
  artistNameClickable: {
    textDecorationLine: 'underline',
  },
  metaText: {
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
