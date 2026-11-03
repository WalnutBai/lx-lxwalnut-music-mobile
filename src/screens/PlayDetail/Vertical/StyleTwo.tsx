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
import Pic, { getCoverSideSize } from './Pic'
import Lyric from './Lyric'
import SongInfo from './components/SongInfo'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useWindowDimensions } from 'react-native'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { lyricMaskProgressFromScroll, setLyricMaskFadeProgress } from '../lyricMaskFade'
import { immersiveCoverFadeFromScroll, setImmersiveCoverFadeProgress } from '../immersiveCoverFade'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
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
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import { playOnlineList } from '@/core/list'
import kgMusicSearch from '@/utils/musicSdk/kg/musicSearch'
import {
  handleShowArtistDetail,
  handleShowMusicSourceDetail,
} from '@/components/OnlineList/listAction'

const STYLE3_INFO_RAISE = scaleSizeH(32)

const StyleTwoInfoPage = ({ componentId }: { componentId: string }) => {
  const playMusicInfo = usePlayMusicInfo()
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
          songs = await wyDailyRec.getSimilarSongs(online.meta.songId, 15)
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
          <TouchableOpacity
            onPress={() =>
              void handleShowArtistDetail(componentId, online, undefined, {
                forceSelector: true,
              })
            }
            activeOpacity={0.6}
          >
            <Text style={styles.infoValue}>{artists.map((artist) => artist.name).join(' / ')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      {/*
        2026-11-03 用户要求：「显示专辑」功能整个删除，播放信息里不再出现专辑行。
        （需要看专辑信息时仍从歌曲操作菜单 / 专辑封面入口进，不受影响。）
      */}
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

const LyricPage = ({
  activeIndex,
  lyricPageIndex,
}: {
  activeIndex: number
  lyricPageIndex: number
}) => {
  /*
    歌词页**常驻挂载**（对齐上游 `content/index.tsx` 的 "Keep Lyric mounted"）。
    原来是「第一次滑到才挂」，歌词列表（几十行富文本）恰好在你滑动的那 300ms 里
    现场创建 —— 左右切换显得又慢又顿。现在进入播放详情页就挂好，
    `active` 只驱动它内部的滚动/定位逻辑，翻页本身零挂载成本。
  */
  return <Lyric active={activeIndex === lyricPageIndex} />
}

const VerticalStyleTwo = memo(({ componentId }: { componentId: string }) => {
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
  const pageIndexRef = useRef(playerPageIndex)
  const isScrollingRef = useRef(false)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const containerRef = useRef<View>(null)
  const lyricAnchorRef = useRef<View>(null)
  const overlayOpacity = useRef(new Animated.Value(0)).current
  const overlayMeasuredRef = useRef(false)
  const [overlayLayout, setOverlayLayout] = useState<{
    top: number
    left: number
    width: number
    /** 浮层可用高度：锚点以下到容器底部，迷你歌词按它决定显示几行 */
    height: number
  } | null>(null)
  const [placeholderHeight, setPlaceholderHeight] = useState(0)
  /** 底部播放条实测高度：迷你歌词的可用区域必须在它之上，不能穿到按钮/进度条底下 */
  const [playerHeight, setPlayerHeight] = useState(0)

  const updateOverlayOpacity = useCallback((value: number) => {
    if (!overlayMeasuredRef.current) return
    overlayOpacity.setValue(Math.min(1, Math.max(0, value)))
  }, [])

  const measureLyricOverlay = useCallback(() => {
    containerRef.current?.measureInWindow((cx, cy, cw, ch) => {
      if (cw === 0 || cy === 0) return
      lyricAnchorRef.current?.measureInWindow((ax, ay, aw) => {
        if (aw === 0 || ay < cy) return
        /*
          ⚠️ 横向只拒绝「整屏级别的偏移」（2026-11-03）。

          `measureInWindow` 是窗口坐标。打开播放详情页 / PagerView 还没停到播放页时，
          `ax - cx` 会带一整个屏宽的偏移（跑到最右）或大负值（跑到最左）——
          这些是脏测量，用户看到的「歌词先出现在最左/最右，几秒后才归位」就是它们。

          静止时锚点相对容器只有一层页面内边距（约 10~30px），
          所以阈值取 120：容得下内边距，但跨页偏移（≥ 一屏宽，竖屏 ≥400）必然被拒。
          ⚠️ 别再把阈值压到个位数——那会把所有正常测量全部拒掉，歌词直接不显示。
        */
        const anchorOffsetX = ax - cx
        if (anchorOffsetX > 120 || anchorOffsetX < -40) return
        setOverlayLayout({
          top: ay - cy,
          left: ax - cx,
          width: aw,
          height: Math.max(0, cy + ch - ay),
        })
        if (!overlayMeasuredRef.current) {
          overlayMeasuredRef.current = true
          if (pageIndexRef.current === playerPageIndex) updateOverlayOpacity(1)
        }
      })
    })
  }, [playerPageIndex, updateOverlayOpacity])

  const { height: winHeight, width: winWidth } = useWindowDimensions()
  const statusBarHeight = useStatusbarHeight()
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')
  const isStyleThree = useSettingValue('playDetail.style.newUI') === 'v3'

  //
  const prevHadInfoRef = useRef(showInfoPage)

  useEffect(() => {
    let target: number
    if (showLyricRef.current) {
      target = lyricPageIndex
    } else if (prevHadInfoRef.current !== showInfoPage) {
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

  const coverSizeRaw = usePlayDetailProfileValue('playDetail.style.coverSize')
  const coverSlotHeight = useMemo(() => {
    const coverSize = typeof coverSizeRaw === 'number' && !isNaN(coverSizeRaw) ? coverSizeRaw : 100
    const coverSide = getCoverSideSize({
      winWidth,
      winHeight,
      statusBarHeight,
      coverSize,
      isNewUI: true,
      maxCoverHeight,
    })
    return Math.max(0, Math.round(coverSide) - STYLE3_INFO_RAISE)
  }, [winWidth, winHeight, statusBarHeight, coverSizeRaw, maxCoverHeight])

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    pageIndexRef.current = nativeEvent.position
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === lyricPageIndex
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }
  const onPageScroll = ({ nativeEvent }: PagerViewOnPageScrollEvent) => {
    setLyricMaskFadeProgress(
      lyricMaskProgressFromScroll(nativeEvent.position, nativeEvent.offset, lyricPageIndex)
    )
    const progress = nativeEvent.position + nativeEvent.offset
    updateOverlayOpacity(1 - Math.min(1, Math.abs(progress - playerPageIndex) * 2.5))
    setImmersiveCoverFadeProgress(
      immersiveCoverFadeFromScroll(nativeEvent.position, nativeEvent.offset, playerPageIndex)
    )
  }
  const onPageScrollStateChanged = ({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
    const scrolling = nativeEvent.pageScrollState !== 'idle'
    isScrollingRef.current = scrolling
    if (scrolling) return
    setLyricMaskFadeProgress(pageIndexRef.current === lyricPageIndex ? 1 : 0)
    setImmersiveCoverFadeProgress(pageIndexRef.current === playerPageIndex ? 0 : 1)
    updateOverlayOpacity(pageIndexRef.current === playerPageIndex ? 1 : 0)
    if (pageIndexRef.current === playerPageIndex) {
      requestAnimationFrame(() => measureLyricOverlay())
    }
  }
  useEffect(() => {
    if (isScrollingRef.current) return
    setLyricMaskFadeProgress(pageIndex === lyricPageIndex ? 1 : 0)
    updateOverlayOpacity(pageIndex === playerPageIndex ? 1 : 0)
    setImmersiveCoverFadeProgress(pageIndex === playerPageIndex ? 0 : 1)
  }, [pageIndex, lyricPageIndex, playerPageIndex, updateOverlayOpacity])
  useEffect(
    () => () => {
      setLyricMaskFadeProgress(0)
      setImmersiveCoverFadeProgress(0)
    },
    []
  )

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
  useEffect(() => {
    const sub = Navigation.events().registerComponentDidAppearListener(
      ({ componentId: appearedId }) => {
        if (appearedId !== componentId) return
        /*
          推入动画期间（整页在平移、PagerView 还没停到播放页）量出来的都是脏数据，
          上面的横向校验会丢弃它们。这里按间隔补几次测量，保证动画一结束
          就能拿到正确位置 —— 而不是"等几秒后某个布局回调才碰巧触发"。
        */
        const timers = [16, 120, 320, 600].map((delay) =>
          setTimeout(() => measureLyricOverlay(), delay),
        )
        return () => timers.forEach(clearTimeout)
      }
    )
    return () => sub.remove()
  }, [componentId, measureLyricOverlay])
  const containerPaddingH = useMemo(() => scaleSizeW(10), [])
  const miniLyricAlignStyle =
    styles[`miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`]
  const restorePage = showLyricRef.current
    ? lyricPageIndex
    : prevHadInfoRef.current !== showInfoPage
      ? playerPageIndex
      : Math.min(pageIndexRef.current, showInfoPage ? 2 : 1)

  return (
    <>
      <Header isNewUI={true} pageIndex={pageIndex} pageCount={showInfoPage ? 3 : 2} />
      <View ref={containerRef} style={styles.container} onLayout={measureLyricOverlay}>
        <PagerView
          key={showInfoPage ? 'three-page' : 'two-page'}
          initialPage={restorePage}
          onPageScroll={onPageScroll}
          onPageScrollStateChanged={onPageScrollStateChanged}
          onPageSelected={onPageSelected}
          style={styles.pagerView}
          ref={pagerViewRef}
        >
          {[
            ...(showInfoPage
              ? [<StyleTwoInfoPage key="info-page" componentId={componentId} />]
              : []),
            <View key="player-page" collapsable={false} style={styles.pageContainer}>
              <Animated.View
                collapsable={false}
                style={[styles.picPageContainerNew, { paddingTop: containerPaddingH }]}
              >
                {isStyleThree ? (
                  <View style={[styles.coverSlotSpacer, { height: coverSlotHeight }]} />
                ) : (
                  <View style={styles.picContainer}>
                    <Pic componentId={componentId} maxCoverHeight={maxCoverHeight} />
                  </View>
                )}
                <View
                  style={[
                    styles.infoContainer,
                    {
                      paddingHorizontal: containerPaddingH,
                      marginTop: isStyleThree ? 0 : containerPaddingH,
                    },
                  ]}
                >
                  <SongInfo />
                  <View
                    ref={lyricAnchorRef}
                    collapsable={false}
                    onLayout={measureLyricOverlay}
                    style={styles.lyricAnchor}
                  />
                  <TouchableOpacity
                    activeOpacity={0.6}
                    onPress={handleSwitchToLyricPage}
                    style={[
                      styles.miniLyricContainerNew,
                      miniLyricAlignStyle,
                      { height: placeholderHeight },
                    ]}
                  />
                </View>
              </Animated.View>
            </View>,
            <View key="lyric-page" collapsable={false}>
              <LyricPage activeIndex={pageIndex} lyricPageIndex={lyricPageIndex} />
            </View>,
          ]}
        </PagerView>
        {(pageIndex === playerPageIndex ||
          (pageIndex === lyricPageIndex && isShowPlayerOnLyric)) && (
          <View
            collapsable={false}
            onLayout={({ nativeEvent }) => {
              const h = Math.round(nativeEvent.layout.height)
              setPlayerHeight((prev) => (prev === h ? prev : h))
            }}
          >
            <Player componentId={componentId} isNewUI={true} />
          </View>
        )}
        <Animated.View
          collapsable={false}
          pointerEvents="none"
          style={[styles.lyricOverlay, overlayLayout, { opacity: overlayOpacity }]}
        >
          <View
            collapsable={false}
            onLayout={({ nativeEvent }) => {
              const h = Math.round(nativeEvent.layout.height)
              setPlaceholderHeight((prev) => (prev === h ? prev : h))
            }}
          >
            <MiniLyric
              onPress={handleSwitchToLyricPage}
              style={[styles.miniLyricContainerNew, miniLyricAlignStyle]}
              labelPrefix="浮层"
              availableHeight={
                /*
                  只有样式三才做多行计算（其它样式保持原来的单行浮层）。
                  可用高度 = 锚点到容器底部 - 底部播放条实测高度，
                  否则歌词会画到进度条 / 按钮底下（穿透）。
                */
                isStyleThree && overlayLayout && playerHeight > 0
                  ? Math.max(0, overlayLayout.height - playerHeight)
                  : undefined
              }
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
  coverSlotSpacer: {
    flexShrink: 0,
    marginTop: 30,
    paddingBottom: 5,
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
