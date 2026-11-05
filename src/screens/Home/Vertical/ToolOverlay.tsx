import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Dimensions, InteractionManager, PanResponder, StyleSheet, View } from 'react-native'
import Animated, {
  Easing as RNEasing,
  ReduceMotion,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import PluginManage from '@/screens/Home/Views/PluginManage'
import ThemePage from '@/screens/Home/Views/Theme'
import DownloadPage from '@/screens/Home/Views/Download'
import XiaoaiSpeaker from '@/screens/Home/Views/XiaoaiSpeaker'
import SettingPage from '@/screens/Home/Views/Setting'
import Header from './Header'
import PageContent from '@/components/PageContent'
import { closeToolPage, useToolPage, type ToolPageKey } from '@/core/toolOverlay'
import { requestSettingDetailBack, setSettingDetailTitle } from '@/core/common'
import commonState from '@/store/common/state'
// same probe as the drawer, so both surfaces can be compared on one table
import { drawerProbeTransition } from '@/utils/drawerPerfProbe'

const DURATION = 260
const SNAP_BACK_DURATION = 160
const EDGE_WIDTH = 26
const POP_RATIO = 0.28
/*
  Mirrors `DrawerLayoutFixed` / commit 948655c: mount the layer, let two still
  frames pass, and only then start the timing. The rasterisation and the React
  commit for the page swap stay out of the first animated frame.
*/
const OPEN_PREHEAT_FRAMES = 2
const CLOSE_SETTLE_FRAMES = 2

/**
 * Tool page overlay (plugin / theme / download / xiaoai / setting).
 *
 * Animation is a single `translateX` driven by Reanimated worklets: it runs on
 * the UI thread enitrely, so no JS work can stall it. The drawer was fixed the
 * same way (commit 948655c) and is smooth with exactly these two ingredients:
 *
 *   1. worklet-driven transform, zero setState while frames are moving;
 *   2. the animated layer is settled before/after the animation, never during.
 *
 * Deliberately NOT used: `renderToHardwareTextureAndroid`. The drawer turned
 * that off (`DRAWER_HW_LAYER = false` in `DrawerLayoutFixed.tsx`) and is smooth
 * without it; toggling it here would rasterise the whole five-page subtree into
 * an offscreen texture on the very first frame of every transition.
 */
export default memo(() => {
  const key = useToolPage()

  const width = Dimensions.get('window').width
  const translateX = useSharedValue(width)
  /** rendered only after the first idle moment, so it never competes with the first screen */
  const [warmed, setWarmed] = useState(false)
  /** keeps the layer on top for the whole exit animation, released afterwards */
  const [onTop, setOnTop] = useState(false)
  /** which page is actually rendered; kept during the exit animation */
  const [shownKey, setShownKey] = useState<ToolPageKey | null>(null)
  /** bumped to remount the setting page so it reopens on its root list */
  const [settingEpoch, setSettingEpoch] = useState(0)

  const shownKeyRef = useRef<ToolPageKey | null>(null)
  shownKeyRef.current = shownKey
  /** invalidates a pending preheated start when another open/close arrives */
  const runToken = useRef(0)

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setWarmed(true))
    return () => {
      task.cancel()
    }
  }, [])

  const isSettingSubPage = () =>
    Boolean(commonState.settingDetailTitle || (global as any).lx.settingDetailActive)

  const finishClose = useCallback(() => {
    /*
      The post-close React commit - page swap, `settingEpoch` remount, global
      flags - used to run inside the animation callback, i.e. on the last
      animated frame. Give the UI two still frames first.
    */
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const wasSetting = shownKeyRef.current === 'setting'
        setOnTop(false)
        setShownKey(null)
        if (wasSetting && isSettingSubPage()) setSettingEpoch((v) => v + 1)
        setSettingDetailTitle(null)
        ;(global as any).lx.settingDetailActive = false
      })
    })
  }, [])

  const handleAnimationEnd = useCallback(
    (opened: boolean, finished: boolean, detailKey: string) => {
      drawerProbeTransition(false, { surface: 'tool', key: detailKey })
      if (!finished) return
      if (!opened) finishClose()
    },
    [finishClose]
  )

  useEffect(() => {
    if (!warmed) return
    const token = ++runToken.current
    const opening = key != null
    if (opening) {
      setShownKey(key)
      setOnTop(true)
      /*
        2026-11-04：本层是「预热」渲染的 —— `warmed` 之后所有页面一直挂在那里，
        只靠 translateX 做进出场。设置页的卡片入场动画（`EnterAnimProvider`）在预热那次挂载
        就已经播完了，用户打开时自然"没有动画"。
        所以打开设置时把 `settingEpoch` 也 +1，让 `SettingPage` 重新挂载一次：
        既顺带满足"每次打开都回到设置首页"，也让卡片动画在真正可见时重播。
      */
      if (key === 'setting') setSettingEpoch((v) => v + 1)
    }
    drawerProbeTransition(true, { surface: 'tool', key: key ?? 'close' })
    cancelAnimation(translateX)

    const start = () => {
      if (runToken.current !== token) return
      translateX.value = withTiming(
        opening ? 0 : width,
        {
          duration: DURATION,
          easing: RNEasing.out(RNEasing.cubic),
          reduceMotion: ReduceMotion.Never,
        },
        (finished) => {
          'worklet'
          runOnJS(handleAnimationEnd)(opening, finished === true, key ?? 'close')
        }
      )
    }

    if (!opening) {
      start()
      return
    }
    /*
      Opening: the page swap above triggers a React commit. Start the transform
      only after those frames are rendered, otherwise commit + rasterisation
      both land on the first animated frame - that is the opening hitch.
    */
    let frame = 0
    let raf = 0
    const preheat = () => {
      frame += 1
      if (frame >= OPEN_PREHEAT_FRAMES) {
        start()
        return
      }
      raf = requestAnimationFrame(preheat)
    }
    raf = requestAnimationFrame(preheat)
    return () => {
      cancelAnimationFrame(raf)
    }
  }, [key, warmed, width, translateX, handleAnimationEnd])

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => evt.nativeEvent.pageX <= EDGE_WIDTH,
      onMoveShouldSetPanResponder: (_evt, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_evt, g) => {
        translateX.value = Math.max(0, g.dx)
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dx > width * POP_RATIO) {
          closeToolPage()
          return
        }
        translateX.value = withTiming(0, {
          duration: SNAP_BACK_DURATION,
          easing: RNEasing.out(RNEasing.cubic),
          reduceMotion: ReduceMotion.Never,
        })
      },
      onPanResponderTerminate: () => {
        translateX.value = withTiming(0, {
          duration: SNAP_BACK_DURATION,
          easing: RNEasing.out(RNEasing.cubic),
          reduceMotion: ReduceMotion.Never,
        })
      },
    })
  ).current

  const slideStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateX: translateX.value }],
    }),
    []
  )

  if (!warmed) return null

  return (
    <Animated.View
      // stays on top for the whole exit animation (just deaf to touches)
      pointerEvents={onTop ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, slideStyle, { zIndex: onTop ? 100 : -1 }]}
      {...panResponder.panHandlers}
    >
      <PageContent>
        <View style={styles.body}>
          <View
            style={[styles.page, shownKey === 'plugin' ? null : styles.pageHidden]}
            pointerEvents={shownKey === 'plugin' ? 'auto' : 'none'}
          >
            <PluginManage onBack={closeToolPage} />
          </View>
          <View
            style={[styles.page, shownKey === 'theme' ? null : styles.pageHidden]}
            pointerEvents={shownKey === 'theme' ? 'auto' : 'none'}
          >
            <ThemePage onBack={closeToolPage} />
          </View>
          <View
            style={[styles.page, shownKey === 'download' ? null : styles.pageHidden]}
            pointerEvents={shownKey === 'download' ? 'auto' : 'none'}
          >
            <DownloadPage onBack={closeToolPage} />
          </View>
          {/*
            xiaoai / setting reuse the shared `Header`: their titles, sub-page
            titles and right-hand actions all live there.
          */}
          <View
            style={[styles.page, shownKey === 'xiaoai' ? null : styles.pageHidden]}
            pointerEvents={shownKey === 'xiaoai' ? 'auto' : 'none'}
          >
            <Header navId="nav_xiaoai" onBack={closeToolPage} />
            <View style={styles.content}>
              <XiaoaiSpeaker />
            </View>
          </View>
          <View
            style={[styles.page, shownKey === 'setting' ? null : styles.pageHidden]}
            pointerEvents={shownKey === 'setting' ? 'auto' : 'none'}
          >
            <Header navId="nav_setting" onBack={closeToolPage} />
            <View style={styles.content}>
              <SettingPage key={`setting_${settingEpoch}`} />
            </View>
          </View>
        </View>
      </PageContent>
    </Animated.View>
  )
})

const styles = StyleSheet.create({
  body: { flex: 1 },
  /*
    All pages stay laid out at all times; switching only flips opacity. A
    `display: none` swap forces a first layout on open (62ms / 41ms measured),
    which is exactly the stutter we are removing.
  */
  page: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  /** plain flex region under the shared header (a page style would cover it) */
  content: { flex: 1 },
  pageHidden: { opacity: 0 },
})
