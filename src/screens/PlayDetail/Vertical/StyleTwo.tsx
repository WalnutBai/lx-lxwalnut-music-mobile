import { memo, useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { View, AppState, Animated, TouchableOpacity, ScrollView } from 'react-native'
import { Navigation } from 'react-native-navigation'

import Header, { HEADER_HEIGHT } from './components/Header'
import Player from './Player'
import PagerView, {
  type PagerViewOnPageSelectedEvent,
  type PagerViewOnPageScrollEvent,
  type PageScrollStateChangedNativeEvent,
} from 'react-native-pager-view'
import Pic from './Pic'
import Lyric from './Lyric'
import SongInfo from './components/SongInfo'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
// 迷你歌词对齐 / 歌词页播放器开关是「四套独立配置」字段（按 样式×方向 分档），
// 必须用 usePlayDetailProfileValue，理由见该 hook 的注释。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
// 歌词页「封面主色」蒙版的过渡进度 —— 滑动过程中跟随手指，不再等翻页停稳才硬切
import { lyricMaskProgressFromScroll, setLyricMaskFadeProgress } from '../lyricMaskFade'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import { scaleSizeW } from '@/utils/pixelRatio'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import wyArtist from '@/utils/musicSdk/wy/artist'
import wyMusicSearch from '@/utils/musicSdk/wy/musicSearch'
import txArtist from '@/utils/musicSdk/tx/artist'
import txMusicSearch from '@/utils/musicSdk/tx/musicSearch'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import wyMusicDetail from '@/utils/musicSdk/wy/musicDetail'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import { playOnlineList } from '@/core/list'
import kgMusicSearch from '@/utils/musicSdk/kg/musicSearch'
import {
  handleShowAlbumDetail,
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
} from '@/components/OnlineList/listAction'

const StyleTwoInfoPage = ({ componentId }: { componentId: string }) => {
  const playMusicInfo = usePlayMusicInfo()
  // 「显示专辑」是四套独立配置字段，按当前方向档案读（详见 usePlayDetailProfileValue）
  const isShowAlbumName = usePlayDetailProfileValue('playDetail.isShowAlbumName')
  const rawMusicInfo = playMusicInfo.musicInfo
  const musicInfo =
    rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
  const supported =
    musicInfo?.source === 'wy' || musicInfo?.source === 'tx' || musicInfo?.source === 'kg'
  const online = supported ? (musicInfo as LX.Music.MusicInfoOnline) : null
  const firstArtist = online?.artists?.[0]
  const artistKey = `${online?.source ?? ''}:${firstArtist?.id ?? ''}:${firstArtist?.mid ?? ''}:${online?.singer ?? ''}`
  const [artistPic, setArtistPic] = useState('')

  useEffect(() => {
    let cancelled = false
    setArtistPic('')
    if (!online)
      return () => {
        cancelled = true
      }

    const loadArtistPic = async () => {
      try {
        let pic = ''
        if (
          firstArtist?.picUrl ||
          firstArtist?.avatar ||
          firstArtist?.cover ||
          firstArtist?.singerPic
        ) {
          pic =
            firstArtist.picUrl ||
            firstArtist.avatar ||
            firstArtist.cover ||
            firstArtist.singerPic ||
            ''
        } else if (online.source === 'wy' && firstArtist?.id) {
          const detail = await wyArtist.getDetail(String(firstArtist.id))
          const artist = detail?.artist || detail
          pic = artist?.avatar || artist?.picUrl || artist?.img1v1Url || artist?.cover || ''
        } else if (online.source === 'tx' && (firstArtist?.mid || firstArtist?.id)) {
          const detail = await txArtist.getDetail(String(firstArtist.mid || firstArtist.id))
          pic = detail?.artist?.picUrl || ''
        } else if (online.source === 'kg') {
          const result = await kgMusicSearch.searchSinger(online.singer, 1, 1)
          pic = result?.list?.[0]?.picUrl || ''
        } else if (online.source === 'wy') {
          // 网易 musicInfo 可能没有 artists（pc 分支只写 singer 串），此时 singer 形如「伊赫、InnerSa」。
          // 实测网易歌手搜索 type=100 对「顿号整串」返回 0 条，导致多歌手歌曲永远取不到头像；
          // 必须按分隔符拆开逐个搜，取第一个命中且带图的结果（单歌手行为保持不变）。
          const names = online.singer
            .split(/[、,，&/]/)
            .map((name) => name.trim())
            .filter(Boolean)
          for (const name of names) {
            const result = await wyMusicSearch.searchSinger(name, 1, 3)
            const list: Array<{ name?: string; picUrl?: string }> = result?.list ?? []
            const found = list.find((s) => s.name === name) ?? list[0]
            if (found?.picUrl) {
              pic = found.picUrl
              break
            }
          }
        } else if (online.source === 'tx') {
          const result = await txMusicSearch.searchSinger(online.singer, 1, 1)
          pic = result?.list?.[0]?.picUrl || ''
        }
        if (!cancelled) setArtistPic(pic)
      } catch {
        if (!cancelled) setArtistPic('')
      }
    }
    void loadArtistPic()
    return () => {
      cancelled = true
    }
  }, [artistKey])

  const [similarSongs, setSimilarSongs] = useState<LX.Music.MusicInfoOnline[]>([])
  const [isSimilarExpanded, setIsSimilarExpanded] = useState(false)
  const theme = useTheme()
  const similarSongKey = `${online?.source ?? ''}:${online?.id ?? ''}`

  useEffect(() => {
    let cancelled = false
    setIsSimilarExpanded(false)
    setSimilarSongs([])
    if (!online || (online.source !== 'wy' && online.source !== 'tx')) {
      return () => {
        cancelled = true
      }
    }

    const loadSimilarSongs = async () => {
      try {
        let songs: LX.Music.MusicInfoOnline[] = []
        if (online.source === 'wy') {
          const rawSongs = await wyDailyRec.getSimilarSongs(online.meta.songId, 15)
          songs = await wyMusicDetail.filterList({
            songs: rawSongs ?? [],
            privileges: [],
            forceQualityDetail: true,
          })
        } else {
          const songId = online.meta.id ?? online.meta.songmid ?? online.meta.songId
          songs = songId == null ? [] : await txDailyRec.getSimilarSongs(songId, 15)
        }
        if (!cancelled) setSimilarSongs((songs ?? []).filter(Boolean).slice(0, 15))
      } catch {
        if (!cancelled) setSimilarSongs([])
      }
    }
    void loadSimilarSongs()
    return () => {
      cancelled = true
    }
  }, [similarSongKey])

  if (!online) return <View style={styles.infoPage} />

  const artists = online.artists?.length
    ? online.artists
    : online.singer
        .split(/[、,，&/]/)
        .filter(Boolean)
        .map((name) => ({ id: name, name: name.trim() }))
  const albumName = online.meta?.albumName
  const visibleSimilarSongs = isSimilarExpanded ? similarSongs : similarSongs.slice(0, 3)

  return (
    <ScrollView contentContainerStyle={styles.infoPageContent} showsVerticalScrollIndicator={false}>
      <View style={styles.infoTopRow}>
        <Text style={styles.infoTitle} numberOfLines={2}>
          {online.name}
        </Text>
      </View>
      <TouchableOpacity
        onPress={() => void handleShowMusicSourceDetail(online)}
        style={styles.infoDetailRow}
        activeOpacity={0.6}
      >
        <Text style={styles.infoDetailText}>歌曲详情</Text>
        <Icon name="chevron-right" size={12} color={theme['c-500']} />
      </TouchableOpacity>
      {online.releaseDate ? <Text style={styles.infoRelease}>{online.releaseDate}发行</Text> : null}
      <View style={styles.infoLine}>
        {artistPic ? <Image url={artistPic} style={styles.infoAvatar} /> : null}
        <Text style={styles.infoLabel}>歌手：</Text>
        <View style={styles.infoInline}>
          {artists.map((artist, index) => (
            <TouchableOpacity
              key={String(artist.id) + index}
              // 与主页面 Header 的歌手点击保持一致：传整首 online、**不传指定歌手** ——
              // handleShowArtistDetail 解析出多位歌手时会从底部弹出艺人选择窗（单歌手直接跳）。
              // ⚠️ 别改成传第三参 preferArtist 直跳被点的这位：那是另一个交互口径（2026-09-19 用户定稿弹窗）。
              onPress={() => void handleShowArtistDetail(componentId, online)}
              activeOpacity={0.6}
            >
              <Text style={styles.infoValue}>
                {artist.name}
                {index < artists.length - 1 ? ' / ' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {isShowAlbumName && albumName ? (
        <View style={styles.infoLine}>
          {online.meta?.picUrl ? (
            <Image url={online.meta.picUrl} style={styles.infoAvatar} />
          ) : null}
          <Text style={styles.infoLabel}>专辑：</Text>
          <TouchableOpacity
            disabled={!online.meta?.albumId}
            onPress={() => handleShowAlbumDetail(componentId, online)}
            activeOpacity={0.6}
            style={styles.infoAlbumItem}
          >
            <Text style={styles.infoValue}>{albumName}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {similarSongs.length ? (
        <View style={styles.similarSection}>
          <View style={styles.similarHeader}>
            <Text style={[styles.similarTitle, { color: theme['c-font'] }]} numberOfLines={1}>
              {`听「${online.name}」的人也在听`}
            </Text>
            {similarSongs.length > 3 ? (
              <TouchableOpacity
                style={styles.similarMoreButton}
                activeOpacity={0.6}
                onPress={() => setIsSimilarExpanded((expanded) => !expanded)}
              >
                <Text style={[styles.similarMoreText, { color: theme['c-primary'] }]}>
                  {isSimilarExpanded ? '收起' : '更多'}
                </Text>
                <Icon name="chevron-right" size={14} color={theme['c-primary']} />
              </TouchableOpacity>
            ) : null}
          </View>
          {visibleSimilarSongs.map((song, index) => (
            <TouchableOpacity
              key={`${song.id}_${index}`}
              style={styles.similarRow}
              activeOpacity={0.7}
              onPress={() => void playOnlineList('style_three_similar', similarSongs, index)}
            >
              <Image url={song.meta?.picUrl} style={styles.similarRowCover} />
              <View style={styles.similarRowInfo}>
                <Text style={[styles.similarRowName, { color: theme['c-font'] }]} numberOfLines={1}>
                  {song.name}
                </Text>
                <Text
                  style={[styles.similarRowArtist, { color: theme['c-500'] }]}
                  numberOfLines={1}
                >
                  {song.singer}
                </Text>
              </View>
              <Icon name="love" size={18} color={theme['c-350']} />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </ScrollView>
  )
}

const LyricPage = ({ activeIndex, lyricPageIndex }: { activeIndex: number; lyricPageIndex: number }) => {
  const initedRef = useRef(false)
  // ⚠️ 不能再用 useMemo(() => <Lyric/>, []) 缓存元素：歌词页常驻挂载后 Lyric 需要
  //    感知「页面是否可见」（active）来做滑入定位。元素身份不影响 React 复用实例
  //    （同类型同位置即更新不重挂），这里按渲染直接传 prop 即可。
  switch (activeIndex) {
    case lyricPageIndex:
      if (!initedRef.current) {
        initedRef.current = true
        // [歌词页] Pager 内首次真正挂载 Lyric（此前该页一直渲染 null）
        console.log('[歌词页] Pager 内首次挂载', JSON.stringify({ lyricPageIndex }))
      }
      return <Lyric active={true} />
    default:
      return initedRef.current ? <Lyric active={false} /> : null
  }
}

const VerticalStyleTwo = memo(({ componentId }: { componentId: string }) => {
  // 转场时间线基准：componentDidAppear / 翻页 / 列表挂载等事件都以它对齐耗时
  const mountTimeRef = useRef(Date.now())
  const playMusicInfo = usePlayMusicInfo()
  const rawMusicInfo = playMusicInfo.musicInfo
  const musicInfo =
    rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
  const showInfoPage =
    musicInfo?.source === 'wy' || musicInfo?.source === 'tx' || musicInfo?.source === 'kg'
  const playerPageIndex = showInfoPage ? 1 : 0
  const lyricPageIndex = showInfoPage ? 2 : 1
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])
  const [pageIndex, setPageIndex] = useState(playerPageIndex)
  const pagerViewRef = useRef<PagerView>(null)
  const showLyricRef = useRef(false)
  // 与 pageIndex 同步的 ref：换歌时要读「用户当前停在哪一页」，
  // 但不能把 pageIndex 写进那个 effect 的依赖（否则 setPageIndex 会自我触发）。
  const pageIndexRef = useRef(playerPageIndex)
  /*
    ⚠️ 滑动中标志 —— 「反向翻页会闪两下」的修复核心，别删。

    写背景蒙版进度的一共有两条路径：跟手的 `onPageScroll`（连续值）与 `pageIndex` 变化时
    下面那个 effect（**直接写终点值**）。后者会被 ViewPager2 在**滑动还没停稳时**触发
    （`ScrollEventAdapter.onScrolled` 的 mDispatchSelected 分支，注释原文
    「Drag started settling, ... dispatch onPageSelected now」），两条路径于是同时往同一个
    Animated.Value 上写：松手瞬间先被写成终点值 → settle 期间又被跟手值拉回中间 →
    最后才平滑走到终点。用户看到的就是「两个过渡」。完整证据链见 StyleOne 同名字段。
  */
  const isScrollingRef = useRef(false)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  /*
    ── 悬浮迷你歌词（歌词延伸到按钮区上方，方案C）──────────────────────────
    ⚠️⚠️ 崩溃红线（2026-09-21 实测闪退，别再踩）：
    styles.container 这个父节点里有 Reanimated 管理的 PagerView（还有条件挂载的 Player）。
    上一版把歌词浮层写成「测量回调完成后才条件挂载」进该容器 → 正好踩中
    Reanimated 3.15.5 的树脱钩 bug（ReanimatedNativeHierarchyManager:337 把待删视图留在
    原生并追加到尾部，下次 manageChildren 按旧下标插入 → IndexOutOfBoundsException
    index=2 count=1）→ 进播放详情页必闪退。
    因此本实现铁律：
      ① 浮层**首帧常驻挂载**（无条件渲染），显隐只动 opacity —— 属性更新不碰原生子视图列表；
      ② 测量回调里只 setStyle（top/left/width），绝不做挂载/卸载；
      ③ 浮层整层 pointerEvents="none"，点击「切歌词页」由页面内等高透明占位承接。
  */
  const containerRef = useRef<View>(null)
  const lyricAnchorRef = useRef<View>(null)
  const overlayOpacity = useRef(new Animated.Value(0)).current
  // 浮层是否已完成首次定位（未定位前保持透明，避免闪现在错误位置）
  const overlayMeasuredRef = useRef(false)
  const [overlayLayout, setOverlayLayout] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)
  // 浮层歌词自然高度 → 回填给页面内占位，保证封面/歌名布局与原来完全一致（防跳动）
  const [placeholderHeight, setPlaceholderHeight] = useState(0)

  // 浮层尺寸诊断：overlayLayout = { top, left, width }（无 height，高度由内容撑开）。
  // 若 width=0 / top=0 且未触发 componentDidAppear 重测 → MiniLyric 在绝对定位父容器里被解析成 0 宽
  // → 当前行/翻译行整条被 overflow:hidden 裁没（翻译行「不渲染」的高频根因）。
  useEffect(() => {
    console.log('[浮层] overlayLayout', JSON.stringify({
      overlay: overlayLayout,
      placeholderHeight,
      measured: overlayMeasuredRef.current,
    }))
  }, [overlayLayout, placeholderHeight])

  const updateOverlayOpacity = useCallback((value: number) => {
    if (!overlayMeasuredRef.current) return
    overlayOpacity.setValue(Math.min(1, Math.max(0, value)))
  }, [])

  // 只更新样式值（top/left/width），绝不挂载/卸载 —— 见上方崩溃红线
  const measureLyricOverlay = useCallback(() => {
    containerRef.current?.measureInWindow((cx, cy, cw) => {
      if (cw === 0) return
      lyricAnchorRef.current?.measureInWindow((ax, ay, aw) => {
        if (aw === 0) return
        setOverlayLayout({ top: ay - cy, left: ax - cx, width: aw })
        if (!overlayMeasuredRef.current) {
          overlayMeasuredRef.current = true
          if (pageIndexRef.current === playerPageIndex) updateOverlayOpacity(1)
        }
      })
    })
  }, [playerPageIndex, updateOverlayOpacity])

  const { height: winHeight } = useWindowSize()
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')

  // 换歌只换内容，不改变用户停留的分页 —— 停在歌词页就继续停在歌词页。
  // （原先这里无条件 setPage(playerPageIndex) 并把 showLyricRef 清掉，导致换歌必回主界面。）
  // 跨平台换歌时「有没有信息页」会变、PagerView 因 key 变化重建，所以 initialPage 也要
  // 跟着走，见下面的 restorePage。
  //
  // ⚠️ 布局页数变化时页码不能按数值 clamp：三页布局（wy/tx/kg）页码 = [信息0, 播放1, 歌词2]，
  // 两页布局（kw 等）= [播放0, 歌词1]。在三页布局停在播放页(1)，切到两页布局后 1 变成歌词页，
  // Math.min(1, 1)=1 会把用户从播放详情页甩进歌词页（2026-09-25 实测 bug）。
  // 因此布局变化时按语义重映射：非歌词页一律落回新布局的播放页。
  // prevHadInfoRef 记录上一次「有没有信息页」：渲染期（restorePage 计算时）持有旧值
  // （effect 在渲染后才更新），正好就是 PagerView 重建前的布局状态。
  const prevHadInfoRef = useRef(showInfoPage)

  useEffect(() => {
    let target: number
    if (showLyricRef.current) {
      target = lyricPageIndex
    } else if (prevHadInfoRef.current !== showInfoPage) {
      // 布局变了（信息页消失/出现）：info 页随旧布局一起消失，其余非歌词页都落回播放页
      target = playerPageIndex
    } else {
      target = Math.min(pageIndexRef.current, showInfoPage ? 2 : 1)
    }
    prevHadInfoRef.current = showInfoPage
    pageIndexRef.current = target
    setPageIndex(target)
    requestAnimationFrame(() => pagerViewRef.current?.setPage(target))
  }, [musicInfo?.id, lyricPageIndex, playerPageIndex, showInfoPage])
  const maxCoverHeight = useMemo(() => {
    const availableHeight = winHeight - HEADER_HEIGHT
    return Math.round(availableHeight * 0.38)
  }, [winHeight])

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    console.log('[PagerView] onPageSelected', JSON.stringify({
      position: nativeEvent.position,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    pageIndexRef.current = nativeEvent.position
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === lyricPageIndex
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }
  // 歌词页蒙版进度跟随手指，见 `lyricMaskProgressFromScroll`（歌词页下标随「有没有信息页」变，
  // 所以下标要传进去，不能写死页码）。
  const onPageScroll = ({ nativeEvent }: PagerViewOnPageScrollEvent) => {
    setLyricMaskFadeProgress(
      lyricMaskProgressFromScroll(nativeEvent.position, nativeEvent.offset, lyricPageIndex)
    )
    // 悬浮歌词跟手淡出（与背景蒙版同一套 position+offset 口径）。
    // ⚠️ 不能用线性 1-距离：那会让淡出横跨整段滑动，页面都切完了迷你歌词还剩大半透明度，
    // 配合视觉暂留表现为「切过去了还没隐藏」、与瞬间消失的底部控制条割裂（用户反馈）。
    // 这里把曲线加速 2.5 倍：滑动距离走到 40% 浮层就完全隐藏（滑回来也是 40% 就出现，
    // 手感对称），绝大多数行程里它都是干净的没了，而不是「还在慢慢变淡」。
    const progress = nativeEvent.position + nativeEvent.offset
    updateOverlayOpacity(1 - Math.min(1, Math.abs(progress - playerPageIndex) * 2.5))
  }
  /*
    滑动状态（idle / dragging / settling）。这里干两件事：

    ① 记录「是否仍在滑动」，供下面那个 effect 判断该不该插手 —— ViewPager2 会在滑动
       尚未停稳时就派发 onPageSelected，见 isScrollingRef 的注释；
    ② 停稳（idle）时按当前页码**精确校正**一次：`onPageScroll` 的最后一帧不保证正好落在
       0 / 1（松手那一帧的 offset 常有零点几的残差），不校正就会停在半路上。
  */
  const onPageScrollStateChanged = ({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
    console.log('[PagerView] 滚动状态', JSON.stringify({
      state: nativeEvent.pageScrollState,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    const scrolling = nativeEvent.pageScrollState !== 'idle'
    isScrollingRef.current = scrolling
    if (scrolling) return
    setLyricMaskFadeProgress(pageIndexRef.current === lyricPageIndex ? 1 : 0)
    // 悬浮迷你歌词的停稳兜底：onPageSelected 在 settle 起步就派发，pageIndex effect 会被
    // isScrollingRef 闸挡掉；settle 期间 onPageScroll 的最后一帧若带残差（或个别帧丢失），
    // 浮层就会卡在半透明甚至不透明状态（表现为「滑到歌词页迷你歌词仍在」）。停稳时按
    // 当前页精确写终点值，与蒙版进度同一时机、同一口径。
    updateOverlayOpacity(pageIndexRef.current === playerPageIndex ? 1 : 0)
  }
  // 页码 = lyricPageIndex 时是歌词页（信息页有无会让它变成 1 或 2，所以要进依赖）。
  // 只处理**非滑动状态**下的页码变化（首帧、程序化跳页、PagerView 重建）；滑动过程中的
  // 变化一律跳过，交给 onPageScroll 的连续值 —— 否则向后翻会被提前写成终点。
  useEffect(() => {
    // [播放页] 页码/Player 可见性变化：进歌词页时 Player 卸载（未开 isShowPlayerOnLyric）
    // 是一次原生层卸载，与翻页动画叠加是「卡顿+分层」的头号嫌疑，打点对齐时刻
    console.log('[播放页] pageIndex', JSON.stringify({
      pageIndex,
      playerPageIndex,
      lyricPageIndex,
      playerVisible: pageIndex === playerPageIndex || (pageIndex === lyricPageIndex && isShowPlayerOnLyric),
      isShowPlayerOnLyric,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    if (isScrollingRef.current) return
    setLyricMaskFadeProgress(pageIndex === lyricPageIndex ? 1 : 0)
    // 非滑动状态下的页码变化（首帧、程序化跳页、PagerView 重建）→ 浮层直接走终点值
    updateOverlayOpacity(pageIndex === playerPageIndex ? 1 : 0)
  }, [pageIndex, lyricPageIndex, playerPageIndex, updateOverlayOpacity])
  // 卸载时归零：离开播放详情页、或旋成横屏都不能残留上一次的进度。单独成一个 effect、
  // 而不是上面那个的清理函数 —— 清理函数分不清「依赖变化」和「卸载」。
  useEffect(() => () => setLyricMaskFadeProgress(0), [])

  const handleSwitchToLyricPage = useCallback(() => {
    pagerViewRef.current?.setPage(lyricPageIndex)
  }, [lyricPageIndex])

  const handleShowPlaylist = useCallback(() => {
    playlistRef.current?.show()
  }, [])

  useEffect(() => {
    if (AppState.currentState === 'active' && !commonState.componentIds.comment) {
      if (isKeepAwake || showLyricRef.current) screenkeepAwake()
      else screenUnkeepAwake()
    }

    const appstateListener = AppState.addEventListener('change', (state) => {
      switch (state) {
        case 'active':
          if ((isKeepAwake || showLyricRef.current) && !commonState.componentIds.comment) {
            screenkeepAwake()
          }
          break
        case 'background':
          screenUnkeepAwake()
          break
      }
    })

    const handleComponentIdsChange = (ids: CommonState['componentIds']) => {
      if (ids.comment) screenUnkeepAwake()
      else if (AppState.currentState === 'active' && (isKeepAwake || showLyricRef.current)) {
        screenkeepAwake()
      }
    }

    global.state_event.on('componentIdsUpdated', handleComponentIdsChange)
    global.app_event.on('switchToLyricPage', handleSwitchToLyricPage)
    global.app_event.on('showPlaylist', handleShowPlaylist)

    return () => {
      global.state_event.off('componentIdsUpdated', handleComponentIdsChange)
      global.app_event.off('switchToLyricPage', handleSwitchToLyricPage)
      global.app_event.off('showPlaylist', handleShowPlaylist)
      appstateListener.remove()
      screenUnkeepAwake()
    }
  }, [isKeepAwake, handleSwitchToLyricPage, handleShowPlaylist])
  // 自动启动播放详情页（waitForRender）时，本页首帧在隐藏态渲染，measureInWindow 拿到错误
  // 坐标（甚至 0），导致悬浮迷你歌词浮层 overlayLayout 错乱 → 浮层宽≈0 → MiniLyric 整条
  // boxWidth≈0 → 歌词被 overflow:hidden 裁没、翻译行不可见、跑马灯也无可视区可动。
  // 页面真正 appear 后再测一次，把浮层锚定回正确位置（measureLyricOverlay 仅更新坐标，
  // overlayMeasuredRef 已为 true，不会重复改 opacity）。
  useEffect(() => {
    const sub = Navigation.events().registerComponentDidAppearListener(
      ({ componentId: appearedId }) => {
        if (appearedId !== componentId) return
        // [播放页] RNN 转场完成时刻：与 mountTime 差值 = 详情页从开始渲染到真正可见的耗时；
        // 若与 [PagerView]/[歌词页] 事件挤在同一时刻，说明转场期间 JS 线程被压住（卡顿实锤）
        console.log('[播放页] componentDidAppear', JSON.stringify({
          msSinceMount: Date.now() - mountTimeRef.current,
        }))
        requestAnimationFrame(() => measureLyricOverlay())
      },
    )
    return () => sub.remove()
  }, [componentId, measureLyricOverlay])
  const containerPaddingH = useMemo(() => scaleSizeW(10), [])
  // 对齐样式只算一次（两处复用：页面内占位 + 悬浮浮层），也避免重复的 TS7053 索引报错翻倍
  const miniLyricAlignStyle =
    styles[`miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`]
  // PagerView 的 key 会随「是否有信息页」变化而重建，而 initialPage 只在挂载那一刻生效：
  // 用当前停留位置（而不是恒定的 playerPageIndex），跨平台换歌才不会被重建打回主界面。
  // ⚠️ 与上面换歌 effect 同一个坑：布局页数变化时不能按数值 clamp（三页的播放页=1，
  // 两页布局的 1=歌词页），要按语义重映射；prevHadInfoRef 此刻仍持有旧布局状态。
  const restorePage = showLyricRef.current
    ? lyricPageIndex
    : prevHadInfoRef.current !== showInfoPage
      ? playerPageIndex
      : Math.min(pageIndexRef.current, showInfoPage ? 2 : 1)

  return (
    <>
      <Header isNewUI={true} pageIndex={pageIndex} pageCount={showInfoPage ? 3 : 2} />
      <View
        ref={containerRef}
        style={styles.container}
        onLayout={measureLyricOverlay}
      >
        <PagerView
          key={showInfoPage ? 'three-page' : 'two-page'}
          initialPage={restorePage}
          onPageScroll={onPageScroll}
          onPageScrollStateChanged={onPageScrollStateChanged}
          onPageSelected={onPageSelected}
          style={styles.pagerView}
          ref={pagerViewRef}
        >
          {
            [
              ...(showInfoPage
                ? [<StyleTwoInfoPage key="info-page" componentId={componentId} />]
                : []),
              <View key="player-page" collapsable={false} style={styles.pageContainer}>
                <Animated.View
                  collapsable={false}
                  style={[styles.picPageContainerNew, { paddingTop: containerPaddingH }]}
                >
                  <View style={styles.picContainer}>
                    <Pic componentId={componentId} maxCoverHeight={maxCoverHeight} />
                  </View>
                  <View
                    style={[
                      styles.infoContainer,
                      { paddingHorizontal: containerPaddingH, marginTop: containerPaddingH },
                    ]}
                  >
                    <SongInfo />
                    {/* 锚点（0 高，标记歌词起点）+ 等高透明占位（承接点击切歌词页、撑住布局）。
                        两者常驻挂载，只更新样式值；歌词本体渲染在 container 末尾的浮层里。 */}
                    <View
                      ref={lyricAnchorRef}
                      collapsable={false}
                      onLayout={measureLyricOverlay}
                      style={styles.lyricAnchor}
                    />
                    <TouchableOpacity
                      activeOpacity={0.6}
                      onPress={handleSwitchToLyricPage}
                      style={[styles.miniLyricContainerNew, miniLyricAlignStyle, { height: placeholderHeight }]}
                    />
                  </View>
                </Animated.View>
              </View>,
              <View key="lyric-page" collapsable={false}>
                <LyricPage activeIndex={pageIndex} lyricPageIndex={lyricPageIndex} />
              </View>,
            ]
          }
        </PagerView>
        {(pageIndex === playerPageIndex || (pageIndex === lyricPageIndex && isShowPlayerOnLyric)) && (
          <Player componentId={componentId} isNewUI={true} />
        )}
        {/* 悬浮迷你歌词 —— ⚠️ 常驻挂载、绝不条件渲染（崩溃红线见组件内注释）。
            视觉画在 Player 之上（后渲染者在上），事件整层穿透，按钮照常可点；
            显隐只由 opacity 驱动（翻页跟手淡出）。 */}
        <Animated.View
          collapsable={false}
          pointerEvents="none"
          style={[styles.lyricOverlay, overlayLayout, { opacity: overlayOpacity }]}
        >
          <View
            collapsable={false}
            onLayout={({ nativeEvent }) => {
              // 浮层内容自然高度 → 回填页面内占位，布局与原 MiniLyric 占位一致、不跳动
              const h = Math.round(nativeEvent.layout.height)
              setPlaceholderHeight((prev) => (prev === h ? prev : h))
            }}
          >
            <MiniLyric
              onPress={handleSwitchToLyricPage}
              style={[styles.miniLyricContainerNew, miniLyricAlignStyle]}
            />
          </View>
        </Animated.View>
      </View>
      <PlayerPlaylist ref={playlistRef} />
    </>
  )
})

export default VerticalStyleTwo

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  pagerView: {
    flex: 1,
  },
  infoPage: {
    flex: 1,
  },
  infoPageContent: {
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 32,
  },
  infoTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  infoDetailRow: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
  },
  similarMoreButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
  },
  similarMoreText: {
    fontSize: 12,
  },
  similarRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
  },
  similarRowCover: {
    width: 48,
    height: 48,
    borderRadius: 6,
    marginRight: 10,
  },
  similarRowInfo: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  similarRowName: {
    fontSize: 15,
  },
  similarRowArtist: {
    marginTop: 3,
    fontSize: 12,
  },
  infoTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '600',
  },
  infoDetailButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
  },
  infoDetailText: {
    color: '#777',
    fontSize: 12,
  },
  infoRelease: {
    marginTop: 4,
    color: '#777',
    fontSize: 12,
  },
  infoLine: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoLabel: {
    color: '#777',
    fontSize: 12,
  },
  infoInline: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  infoValue: {
    color: '#555',
    fontSize: 14,
  },
  infoAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 8,
    flexShrink: 0,
  },
  infoAlbumItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  pageContainer: {
    flex: 1,
    flexDirection: 'column',
    position: 'relative',
  },
  picPageContainerNew: {
    flex: 1,
    flexDirection: 'column',
    position: 'relative',
    overflow: 'hidden',
  },
  picContainer: {
    alignItems: 'center',
    flexShrink: 0,
  },
  infoContainer: {
    flex: 0,
    flexShrink: 0,
  },
  miniLyricContainerNew: {
    paddingHorizontal: 10,
  },
  miniLyricAlignLeft: {
    alignItems: 'flex-start',
  },
  miniLyricAlignCenter: {
    alignItems: 'center',
  },
  miniLyricAlignRight: {
    alignItems: 'flex-end',
  },
  lyricAnchor: {
    height: 0,
  },
  lyricOverlay: {
    position: 'absolute',
  },
  similarSection: {
    marginTop: 18,
  },
  similarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  similarTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  similarGrid: {
    flexDirection: 'column',
  },
  similarCard: {
    width: '100%',
  },
  similarCover: {
    width: 48,
    height: 48,
  },
  similarName: {
    fontSize: 11,
  },
  similarArtist: {
    fontSize: 10,
  },
})
