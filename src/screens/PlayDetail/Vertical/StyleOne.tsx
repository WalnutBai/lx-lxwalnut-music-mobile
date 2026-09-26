import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { memo, useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { View, AppState, Animated } from 'react-native'

import Header from './components/Header'
import Player from './Player'
import PagerView, {
  type PagerViewOnPageSelectedEvent,
  type PagerViewOnPageScrollEvent,
  type PageScrollStateChangedNativeEvent,
} from 'react-native-pager-view'
import Pic from './Pic'
import Lyric from './Lyric'
import MiniLyric from '../components/MiniLyric'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
// 迷你歌词对齐 / 歌词页播放器开关是「四套独立配置」字段（按 样式×方向 分档），
// 必须用 usePlayDetailProfileValue，理由见该 hook 的注释。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
// 歌词页「封面主色」蒙版的过渡进度 —— 滑动过程中跟随手指，不再等翻页停稳才硬切
import { lyricMaskProgressFromScroll, setLyricMaskFadeProgress } from '../lyricMaskFade'
import PlayerPlaylist, { type PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'

const LyricPage = ({ activeIndex }: { activeIndex: number }) => {
  const initedRef = useRef(false)
  const lyric = useMemo(() => <Lyric />, [])
  switch (activeIndex) {
    case 1:
      if (!initedRef.current) initedRef.current = true
      return lyric
    default:
      return initedRef.current ? lyric : null
  }
}

const VerticalStyleOne = memo(({ componentId }: { componentId: string }) => {
  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])
  const [pageIndex, setPageIndex] = useState(0)
  const pagerViewRef = useRef<PagerView>(null)
  const showLyricRef = useRef(false)
  /*
    ⚠️ 这个 ref 是「反向翻页会闪两下」的修复核心，别删。

    写背景蒙版进度的一共有两条路径：跟手的 `onPageScroll`（连续值）与 `pageIndex` 变化时
    下面那个 effect（**直接写终点值 0 / 1**）。后者会被 ViewPager2 在**滑动还没停稳时**触发，
    两条路径于是同时往同一个 Animated.Value 上写，反向翻页表现为：

      松手时 onPageSelected 先把进度写成 0（画面闪回原色板）
      → settle 期间 onPageScroll 又写回 ≈0.6（跳回两色板混合的中间态）
      → 最后才平滑降回 0

    用户看到的就是「先闪一下、再有过渡到终点」＝他描述的「两个过渡」。

    证据链：
    ① `androidx.viewpager2.widget.ScrollEventAdapter.onScrolled`（ViewPager2 1.x）里，
       onPageSelected 由 `mDispatchSelected` 分支派发，该分支自己的注释原文是
       「Drag started settling, need to calculate target page and dispatch onPageSelected now」
       —— 即**松手、settle 刚起步**就派发，而不是等画面停稳；同一分支里 mTarget 的判定
       两个方向还不一样：
         mTarget = scrollingForward && mScrollValues.mOffsetPx != 0
                 ? mScrollValues.mPosition + 1 : mScrollValues.mPosition;
       向前翻要额外满足 mOffsetPx != 0，向后翻直接取 firstVisibleItemPosition。
    ② 本页 `onPageScroll` / `onPageScrollStateChanged` / `onPageSelected` 三个回调最终都
       通往同一个 `lyricMaskFadeProgress`，谁都不带优先级。

    修法 = 给「写终点值」这条路加一道闸：滑动期间（dragging / settling）一律让路，
    只认停稳（idle）后的校正 + 非滑动状态下的页码变化（首帧、程序化跳页、PagerView 重建）。
  */
  const isScrollingRef = useRef(false)
  /** 与 pageIndex 同步的 ref：idle 校正时要读最新页，闭包里的 state 会拿到旧值 */
  const pageIndexRef = useRef(0)
  const playlistRef = useRef<PlayerPlaylistType>(null)
  const miniLyricAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isKeepAwake = useSettingValue('playDetail.isKeepAwake')

  const onPageSelected = ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    pageIndexRef.current = nativeEvent.position
    setPageIndex(nativeEvent.position)
    showLyricRef.current = nativeEvent.position === 1
    if (isKeepAwake || showLyricRef.current) {
      screenkeepAwake()
    } else {
      screenUnkeepAwake()
    }
  }
  // 歌词页蒙版进度跟随手指：滑动过程中就把它做完（0→1），不再等 onPageSelected 硬切。
  // 位置口径见 `lyricMaskProgressFromScroll`（ViewPager2 的 position/offset）。
  const onPageScroll = ({ nativeEvent }: PagerViewOnPageScrollEvent) => {
    setLyricMaskFadeProgress(lyricMaskProgressFromScroll(nativeEvent.position, nativeEvent.offset, 1))
  }
  /*
    滑动状态（idle / dragging / settling）。这里干两件事：

    ① 记录「是否仍在滑动」，供下面那个 effect 判断该不该插手 —— ViewPager2 会在滑动
       尚未停稳时就派发 onPageSelected，见 isScrollingRef 的注释；
    ② 停稳（idle）时按当前页码**精确校正**一次：`onPageScroll` 的最后一帧不保证正好落在
       0 / 1（松手那一帧的 offset 常有零点几的残差），不校正就会停在半路上。
  */
  const onPageScrollStateChanged = ({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
    const scrolling = nativeEvent.pageScrollState !== 'idle'
    isScrollingRef.current = scrolling
    if (scrolling) return
    setLyricMaskFadeProgress(pageIndexRef.current === 1 ? 1 : 0)
  }
  // 页码 1 = 歌词页。只处理**非滑动状态**下的页码变化（首帧、程序化跳页、PagerView 重建）：
  // 滑动过程中的页码变化一律跳过，交给 onPageScroll 的连续值 —— 否则向后翻会被提前写成终点。
  useEffect(() => {
    if (isScrollingRef.current) return
    setLyricMaskFadeProgress(pageIndex === 1 ? 1 : 0)
  }, [pageIndex])
  // 卸载时归零：离开播放详情页、或旋成横屏（横屏不分页、歌词常驻）都不能残留上一次的进度。
  // 单独成一个 effect、而不是上面那个的清理函数 —— 清理函数分不清「依赖变化」和「卸载」，
  // 写成清理就等于每次翻页都先归零一次，正是要避免的那件事。
  useEffect(() => () => setLyricMaskFadeProgress(0), [])

  const handleSwitchToLyricPage = useCallback(() => {
    pagerViewRef.current?.setPage(1)
  }, [])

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
  return (
    <>
      <Header isNewUI={false} pageIndex={pageIndex} />
      <View style={styles.container}>
        <PagerView
          onPageScroll={onPageScroll}
          onPageScrollStateChanged={onPageScrollStateChanged}
          onPageSelected={onPageSelected}
          style={styles.pagerView}
          ref={pagerViewRef}
        >
          <View collapsable={false} style={styles.pageContainer}>
            <Animated.View collapsable={false} style={styles.picPageContainerOld}>
              <Pic componentId={componentId} />
              <MiniLyric
                onPress={handleSwitchToLyricPage}
                labelPrefix="页内"
                style={[
                  styles.miniLyricContainer,
                  styles[
                    `miniLyricAlign${miniLyricAlign.charAt(0).toUpperCase() + miniLyricAlign.slice(1)}`
                  ],
                ]}
              />
            </Animated.View>
          </View>
          <View collapsable={false}>
            <LyricPage activeIndex={pageIndex} />
          </View>
        </PagerView>
        {(pageIndex === 0 || (pageIndex === 1 && isShowPlayerOnLyric)) && (
          <Player componentId={componentId} isNewUI={false} />
        )}
      </View>
      <PlayerPlaylist ref={playlistRef} />
    </>
  )
})

export default VerticalStyleOne

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  pagerView: {
    flex: 1,
  },
  pageContainer: {
    flex: 1,
    position: 'relative',
  },
  picPageContainerOld: {
    flex: 1,
    justifyContent: 'center',
    position: 'relative',
  },
  miniLyricContainer: {
    position: 'absolute',
    bottom: '6%',
    left: 0,
    right: 0,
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
})
