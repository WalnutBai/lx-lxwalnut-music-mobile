import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { InteractionManager, PanResponder, StyleSheet, View } from 'react-native'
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
import { useTheme } from '@/store/theme/hook'
// same probe as the drawer, so both surfaces can be compared on one table
import { drawerProbeTransition } from '@/utils/drawerPerfProbe'
import { useOrientationActive, useWindowDimensions } from '@/utils/windowMetrics'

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
 * Two hosts, one implementation:
 *
 *   - `overlay` (portrait, default): `absoluteFill` on the home screen, i.e. the
 *     tool page covers everything including the drawer area. There is no
 *     permanent sidebar to keep usable there.
 *   - `pane` (landscape): mounted inside the content column only, so the left
 *     `Aside` stays visible and tappable. Full-screen covering would make the
 *     sidebar unreachable and force a back-out before switching again.
 *     The slide transform is unchanged; the parent column clips it.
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
export default memo(({ variant = 'overlay' }: { variant?: 'overlay' | 'pane' }) => {
  const theme = useTheme()
  const active = useOrientationActive()
  const key = useToolPage()
  /** `pane` = landscape: fills the content column only, the aside stays usable */
  const isPane = variant === 'pane'

  const { width } = useWindowDimensions()
  const translateX = useSharedValue(width)
  /** keeps the layer on top for the whole exit animation, released afterwards */
  const [onTop, setOnTop] = useState(false)
  /** which page is actually rendered; kept during the exit animation */
  const [shownKey, setShownKey] = useState<ToolPageKey | null>(null)
  /** pages are mounted on first open and stay mounted until this host unmounts */
  const [mountedKeys, setMountedKeys] = useState<Partial<Record<ToolPageKey, boolean>>>({})
  const [warmed, setWarmed] = useState(false)
  /** bumped to remount the setting page so it reopens on its root list */
  const [settingEpoch, setSettingEpoch] = useState(0)

  const shownKeyRef = useRef<ToolPageKey | null>(null)
  shownKeyRef.current = shownKey
  /** invalidates a pending preheated start when another open/close arrives */
  const runToken = useRef(0)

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
    (opened: boolean, finished: boolean, detailKey: string, token: number) => {
      drawerProbeTransition(false, { surface: 'tool', key: detailKey })
      /*
        2026-11-05: only the newest animation round may change state.
        A rotation (width change) reruns the effect below: cancel the running
        animation and start a new one. The old callback then arrives with
        `finished === false` and used to return early, so the closing path
        never reached `finishClose()`: `onTop` stayed true and `translateX`
        stayed 0 — a full-screen zIndex-100 layer on top of the home page, all
        buttons dead, not even press feedback (user report: after rotating
        back to portrait, sidebar / tool list / xiaoai / plugin manager /
        theme manager all stopped responding). Now an expired token is dropped,
        and an interrupted (finished=false) close still finishes.
      */
      if (token !== runToken.current) return
      if (!finished || !opened) finishClose()
    },
    [finishClose]
  )

  useEffect(() => {
    if (!active || warmed) return
    const warm = () => {
      setMountedKeys({
        plugin: true,
        theme: true,
        download: true,
        xiaoai: true,
        setting: true,
      })
      setWarmed(true)
    }
    const task = InteractionManager.runAfterInteractions(warm)
    const timer = setTimeout(warm, 600)
    return () => {
      task.cancel()
      clearTimeout(timer)
    }
  }, [active, warmed])

  useEffect(() => {
    if (active) return
    runToken.current += 1
    cancelAnimation(translateX)
    translateX.value = width
    setOnTop(false)
    setShownKey(null)
    setSettingDetailTitle(null)
    ;(global as any).lx.settingDetailActive = false
    if (key != null) closeToolPage()
  }, [active, key, width, translateX])

  useEffect(() => {
    if (!active) return
    const token = ++runToken.current
    const opening = key != null
    if (opening) {
      setShownKey(key)
      setOnTop(true)
      setWarmed(true)
      setMountedKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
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
          runOnJS(handleAnimationEnd)(opening, finished === true, key ?? 'close', token)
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
  }, [active, key, width, translateX, handleAnimationEnd])

  /*
    Rotation: collapse the tool layer. Both `translateX` and `onTop` were
    computed for the old width, so after a rotation the layer easily ends up
    "invisible page but layer still there"; instead of rescuing each flag, go
    back to the home page (the user needs to see the new layout anyway).
  */
  const prevWidthRef = useRef(width)
  useEffect(() => {
    if (prevWidthRef.current === width) return
    prevWidthRef.current = width
    if (key != null) closeToolPage()
  }, [width, key])

  useEffect(() => {
    // This layer is absoluteFill + zIndex:100: with onTop=true it blocks the whole screen
    console.log(`[Drawer][Tool] onTop=${onTop} shownKey=${shownKey}`)
  }, [onTop, shownKey])

  /*
    Last resort: no tool page is shown (`key` and `shownKey` are both null) but
    `onTop` is still set, which means the close animation was swallowed by a
    rotation / interruption and never reached `finishClose`. Force the closing
    state here: move the layer off screen, drop touch, clear the setting
    sub-page flag. Otherwise that empty zIndex-100 shell keeps covering the
    home page and no button responds (the bug users reported on 2026-11-05).
  */
  useEffect(() => {
    if (key != null || shownKey != null || !onTop) return
    setOnTop(false)
    translateX.value = width
    setSettingDetailTitle(null)
    ;(global as any).lx.settingDetailActive = false
  }, [key, shownKey, onTop, width, translateX])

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
      style={[
        StyleSheet.absoluteFill,
        slideStyle,
        {
          zIndex: onTop ? 1200 : -1,
          // Opaque backstop: this layer sits above the still-mounted search page.
          // PageContent's bg can be translucent under a dynamic background, which
          // let the underlying hot-search list bleed through (user 2026-11-29 report).
          backgroundColor: theme['c-page-base'],
        },
      ]}
      /*
        In `pane` mode the left edge of this layer is the aside's right border, not
        the screen edge, so the overlay's edge-swipe entry check would never match.
        The pane has its own visible back button; keep the gesture out of the way
        instead of guessing a second edge rule.
      */
      {...(isPane ? {} : panResponder.panHandlers)}
    >
      <PageContent>
        <View style={styles.body}>
          {mountedKeys.plugin ? (
            <View
              style={[styles.page, shownKey === 'plugin' ? null : styles.pageHidden]}
              pointerEvents={shownKey === 'plugin' ? 'auto' : 'none'}
            >
              <PluginManage onBack={closeToolPage} />
            </View>
          ) : null}
          {mountedKeys.theme ? (
            <View
              style={[styles.page, shownKey === 'theme' ? null : styles.pageHidden]}
              pointerEvents={shownKey === 'theme' ? 'auto' : 'none'}
            >
              <ThemePage onBack={closeToolPage} />
            </View>
          ) : null}
          {mountedKeys.download ? (
            <View
              style={[styles.page, shownKey === 'download' ? null : styles.pageHidden]}
              pointerEvents={shownKey === 'download' ? 'auto' : 'none'}
            >
              <DownloadPage onBack={closeToolPage} />
            </View>
          ) : null}
          {/*
            xiaoai / setting reuse the shared `Header`: their titles, sub-page
            titles and right-hand actions all live there.
          */}
          {mountedKeys.xiaoai ? (
            <View
              style={[styles.page, shownKey === 'xiaoai' ? null : styles.pageHidden]}
              pointerEvents={shownKey === 'xiaoai' ? 'auto' : 'none'}
            >
              <Header navId="nav_xiaoai" onBack={closeToolPage} />
              <View style={styles.content}>
                <XiaoaiSpeaker />
              </View>
            </View>
          ) : null}
          {mountedKeys.setting ? (
            <View
              style={[styles.page, shownKey === 'setting' ? null : styles.pageHidden]}
              pointerEvents={shownKey === 'setting' ? 'auto' : 'none'}
            >
              <Header navId="nav_setting" onBack={closeToolPage} />
              <View style={styles.content}>
                <SettingPage key={`setting_${settingEpoch}`} />
              </View>
            </View>
          ) : null}
        </View>
      </PageContent>
    </Animated.View>
  )
})

const styles = StyleSheet.create({
  body: { flex: 1 },
  /*
    A page stays laid out once mounted so switching between opened pages only
    flips opacity instead of paying a fresh layout on every open.
  */
  page: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  /** plain flex region under the shared header (a page style would cover it) */
  content: { flex: 1 },
  pageHidden: { opacity: 0 },
})
