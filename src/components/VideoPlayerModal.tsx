import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  PixelRatio,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import Video, { type VideoRef } from 'react-native-video'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Path } from 'react-native-svg'
import Slider from '@react-native-community/slider'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import settingState from '@/store/setting/state'
import { useStatusbarHeight } from '@/store/common/hook'
import useBottomInset from '@/hooks/useBottomInset'
import {
  getCutoutLeftPx,
  setScreenOrientation,
  setSystemBarsHidden,
  setSystemBarsVisibility,
} from '@/utils/nativeModules/utils'
import {
  MV_HOLD_SPEEDS,
  MV_SPEEDS,
  getMvPlayerPrefs,
  getMvQualities,
  resolveMvUrl,
  saveMvPlayerPrefs,
  type MvPlaybackRequest,
  type MvQuality,
} from '@/core/mv'
import { toast } from '@/utils/tools'

export interface VideoPlayerModalType {
  show: (request: MvPlaybackRequest | string) => void
}

const AUTO_HIDE_MS = 3000
const HOLD_TRIGGER_MS = 350
const DOUBLE_TAP_MS = 260

const WHITE = '#FFFFFF'
const WHITE_70 = 'rgba(255,255,255,0.7)'
const WHITE_28 = 'rgba(255,255,255,0.28)'
const SCRIM = ['rgba(0,0,0,0.72)', 'rgba(0,0,0,0.32)', 'rgba(0,0,0,0)']
const SCRIM_BOTTOM = ['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.86)']

const ArrowBackIcon = ({ size = 25, color = WHITE }: { size?: number; color?: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" fill={color} />
  </Svg>
)

const FullscreenIcon = ({
  size = 22,
  color = WHITE,
  exit = false,
}: {
  size?: number
  color?: string
  exit?: boolean
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      d={
        exit
          ? 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z'
          : 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z'
      }
      fill={color}
    />
  </Svg>
)

const formatTime = (seconds: number): string => {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

const formatRate = (rate: number): string => `${String(rate).replace(/\.0$/, '')}x`

const OptionChip = ({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) => (
  <TouchableOpacity
    style={[styles.optionChip, selected ? styles.optionChipSelected : null]}
    onPress={onPress}
    activeOpacity={0.8}
  >
    <Text size={13} color={selected ? '#0B0B0C' : WHITE} style={styles.optionChipText}>
      {label}
    </Text>
  </TouchableOpacity>
)

const TopChip = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <TouchableOpacity style={styles.topChip} onPress={onPress} activeOpacity={0.75}>
    <Text size={12.5} color={WHITE} style={styles.topChipText}>
      {label}
    </Text>
  </TouchableOpacity>
)

export default forwardRef<VideoPlayerModalType, {}>((_props, ref) => {
  const videoRef = useRef<VideoRef>(null)
  const landscapeRef = useRef(false)
  const previousOrientationRef = useRef<'landscape' | 'portrait'>('portrait')
  const pendingSeekRef = useRef<number | null>(null)
  const slidingRef = useRef(false)
  const positionRef = useRef(0)
  const requestRef = useRef<MvPlaybackRequest | null>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTapRef = useRef(0)
  const holdingRef = useRef(false)

  const statusBarHeight = useStatusbarHeight()
  const bottomInset = useBottomInset()

  const [request, setRequest] = useState<MvPlaybackRequest | null>(null)
  const [url, setUrl] = useState('')
  const [resolution, setResolution] = useState<number | null>(null)
  const [paused, setPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [holdRate, setHoldRate] = useState<number | null>(null)
  const [holdSpeed, setHoldSpeed] = useState(2)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffering, setBuffering] = useState(true)
  const [switching, setSwitching] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [panel, setPanel] = useState<'speed' | 'quality' | null>(null)
  const [landscape, setLandscape] = useState(false)
  const [cutoutLeft, setCutoutLeft] = useState(() => {
    const screen = Dimensions.get('screen')
    const window = Dimensions.get('window')
    return Math.max(0, screen.width - window.width)
  })

  useEffect(() => {
    const updateCutout = () => {
      void getCutoutLeftPx().then((px) => {
        setCutoutLeft(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    updateCutout()
    const subscription = Dimensions.addEventListener('change', updateCutout)
    return () => subscription.remove()
  }, [])

  const qualities = useMemo<MvQuality[]>(
    () => (request?.target ? getMvQualities(request.target.platform, request.target.id) : []),
    [request]
  )
  const source = useMemo(() => ({ uri: url }), [url])

  const restoreScreen = useCallback(() => {
    if (!landscapeRef.current) return
    landscapeRef.current = false
    setLandscape(false)
    setScreenOrientation(previousOrientationRef.current)
    setSystemBarsVisibility(
      settingState.setting['common.hideNavigationBar'] === true,
      settingState.setting['common.hideStatusBar'] === true
    )
  }, [])

  const enterLandscape = useCallback(() => {
    const { width, height } = Dimensions.get('window')
    previousOrientationRef.current = width > height ? 'landscape' : 'portrait'
    landscapeRef.current = true
    setLandscape(true)
    setScreenOrientation('landscape')
    setSystemBarsHidden(true)
    setControlsVisible(true)
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (landscapeRef.current) {
      restoreScreen()
      setControlsVisible(true)
    } else {
      enterLandscape()
    }
  }, [enterLandscape, restoreScreen])

  const close = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current)
    hideTimerRef.current = null
    holdTimerRef.current = null
    tapTimerRef.current = null
    holdingRef.current = false
    pendingSeekRef.current = null
    requestRef.current = null

    setPanel(null)
    setControlsVisible(true)
    setPaused(true)
    setHoldRate(null)
    setRequest(null)
    setUrl('')
    setResolution(null)
    setPosition(0)
    positionRef.current = 0
    setDuration(0)
    setBuffering(true)
    setSwitching(false)
    restoreScreen()
  }, [restoreScreen])

  useImperativeHandle(
    ref,
    () => ({
      show(next) {
        const normalized: MvPlaybackRequest = typeof next === 'string' ? { url: next } : next
        requestRef.current = normalized
        setRequest(normalized)
        setUrl(normalized.url)
        setResolution(normalized.resolution ?? null)
        setPaused(false)
        setRate(1)
        setHoldRate(null)
        setPosition(0)
        positionRef.current = 0
        setDuration(0)
        setBuffering(true)
        setSwitching(false)
        setControlsVisible(true)
        setPanel(null)
        pendingSeekRef.current = null
        void getMvPlayerPrefs().then((prefs) => setHoldSpeed(prefs.holdSpeed))
      },
    }),
    []
  )

  const handleRequestClose = useCallback(() => {
    if (landscapeRef.current) {
      restoreScreen()
      setControlsVisible(true)
    } else {
      close()
    }
  }, [close, restoreScreen])

  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current)
      if (landscapeRef.current) {
        setScreenOrientation(previousOrientationRef.current)
        setSystemBarsVisibility(
          settingState.setting['common.hideNavigationBar'] === true,
          settingState.setting['common.hideStatusBar'] === true
        )
      }
    },
    []
  )

  useEffect(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    if (!request || !controlsVisible || paused || panel) return
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), AUTO_HIDE_MS)
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [controlsVisible, panel, paused, request])

  /**
   * **竖屏时底部导航栏（小白条/手势条）区域不被弹窗覆盖的修法。**
   *
   * RN 的 Modal 是独立窗口，默认高度扣掉导航栏 → 那一条露出的是背后的界面。
   * 上策本来是 `<Modal navigationBarTranslucent>`，但 RN 0.73.11 压根没实现这个 prop
   * （`Libraries/Modal/Modal.js`、`ReactModalHostView.java` 里都查不到），写了不生效。
   *
   * 本仓原生侧已有现成能力：`UtilsModule.applyToDialogDecorView`
   * （`android/app/src/main/java/com/lxwalnut/music/mobile/utils/UtilsModule.java:223-255`）
   * 会给**包括 dialog 在内的所有窗口** decorView 补 `SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION`，
   * 让窗口延伸到手势条后面。但它只在 `setSystemBarsVisibility/Hidden` 被调用时才执行，
   * 所以弹窗打开后按当前设置重放一次即可 —— 用户的「隐藏导航栏」设置照旧生效，没有被覆盖。
   */
  useEffect(() => {
    if (!request) return
    const reapplySystemBars = () =>
      setSystemBarsVisibility(
        settingState.setting['common.hideNavigationBar'] === true,
        settingState.setting['common.hideStatusBar'] === true
      )
    // dialog 窗口要等 Modal 真正 attach 后才进 WindowManagerGlobal.mViews：先等一帧，再 150ms 兜底重放
    requestAnimationFrame(reapplySystemBars)
    const timer = setTimeout(reapplySystemBars, 150)
    return () => {
      clearTimeout(timer)
    }
  }, [request])

  const togglePlay = useCallback(() => setPaused((current) => !current), [])

  const handlePressIn = useCallback(() => {
    holdTimerRef.current = setTimeout(() => {
      holdingRef.current = true
      setHoldRate(holdSpeed)
    }, HOLD_TRIGGER_MS)
  }, [holdSpeed])

  const handlePressOut = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    if (holdingRef.current) {
      holdingRef.current = false
      setHoldRate(null)
      return
    }
    const now = Date.now()
    if (now - lastTapRef.current <= DOUBLE_TAP_MS) {
      lastTapRef.current = 0
      if (tapTimerRef.current) {
        clearTimeout(tapTimerRef.current)
        tapTimerRef.current = null
      }
      setPaused((current) => !current)
      return
    }
    lastTapRef.current = now
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current)
    tapTimerRef.current = setTimeout(() => {
      tapTimerRef.current = null
      setControlsVisible((current) => !current)
    }, DOUBLE_TAP_MS)
  }, [])

  const handleLoad = useCallback((data: { duration: number }) => {
    setDuration(data.duration ?? 0)
    setBuffering(false)
    setSwitching(false)
    const seekTo = pendingSeekRef.current
    pendingSeekRef.current = null
    if (seekTo != null && seekTo > 0) videoRef.current?.seek(seekTo)
  }, [])

  const handleProgress = useCallback((data: { currentTime: number }) => {
    if (!slidingRef.current) {
      positionRef.current = data.currentTime
      setPosition(data.currentTime)
    }
    setBuffering((current) => (current ? false : current))
  }, [])

  const switchQuality = useCallback(
    async (next: number) => {
      setPanel(null)
      const current = requestRef.current
      if (!current?.target || next === resolution) return
      const resumeAt = positionRef.current
      setSwitching(true)
      try {
        const nextUrl = await resolveMvUrl(current.target, next)
        pendingSeekRef.current = resumeAt
        const updated: MvPlaybackRequest = { ...current, url: nextUrl, resolution: next }
        requestRef.current = updated
        setRequest(updated)
        setResolution(next)
        setUrl(nextUrl)
        saveMvPlayerPrefs({ resolution: next })
      } catch (error) {
        setSwitching(false)
        toast(error instanceof Error ? error.message : '切换清晰度失败')
      }
    },
    [resolution]
  )

  if (!request) return null

  const currentQualityLabel = qualities.find((item) => item.resolution === resolution)?.label ?? ''
  const canSwitchQuality = qualities.length > 1 && !!request.target
  const effectiveRate = holdRate ?? rate
  const title = request.title || request.artist || '音乐视频'
  const topPadding = (landscape ? 10 : statusBarHeight) + 8
  const bottomPadding = (landscape ? 14 : bottomInset) + 10

  return (
    <Modal
      animationType="none"
      transparent
      statusBarTranslucent
      /*
        ⚠️ 注意：**不要**加 `navigationBarTranslucent`（本仓 RN 0.73.11 根本没实现这个 prop，
        `Libraries/Modal/Modal.js` 与 `ReactModalHostView.java` 里都查不到，写了是 no-op）。
        Modal 是独立窗口、默认高度扣掉导航栏，竖屏底部那一条会露出背后的界面 ——
        修法见下面 `reapplySystemBars` 那个 effect（重放原生 `applyToDialogDecorView`）。
      */
      hardwareAccelerated
      visible
      onRequestClose={handleRequestClose}
    >
      <View style={styles.overlay}>
        {url ? (
          <Video
            ref={videoRef}
            source={source}
            style={[styles.video, { left: -cutoutLeft, right: -cutoutLeft }]}
            resizeMode="contain"
            paused={paused}
            rate={effectiveRate}
            progressUpdateInterval={250}
            onLoad={handleLoad}
            onProgress={handleProgress}
            onBuffer={(event) => setBuffering(event.isBuffering)}
            onEnd={() => {
              setPaused(true)
              setControlsVisible(true)
            }}
            onError={(error) => {
              console.error('MV Error:', error)
              toast('MV 播放失败')
              close()
            }}
          />
        ) : null}

        <Pressable
          style={styles.gestureLayer}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
        />

        {paused && url && !buffering && !switching ? (
          <View style={styles.centerPlayWrap} pointerEvents="box-none">
            <TouchableOpacity style={styles.centerPlay} onPress={togglePlay} activeOpacity={0.8}>
              <Icon name="play" size={30} color={WHITE} />
            </TouchableOpacity>
          </View>
        ) : null}

        {holdRate != null ? (
          <View style={styles.holdBadge} pointerEvents="none">
            <Text size={13} color={WHITE}>{`${formatRate(holdRate)} 倍速播放中`}</Text>
          </View>
        ) : null}

        {(buffering || switching) && url ? (
          <View style={styles.loading} pointerEvents="none">
            <ActivityIndicator size="large" color={WHITE} />
          </View>
        ) : null}

        {controlsVisible ? (
          <View style={styles.chrome} pointerEvents="box-none">
            <LinearGradient
              colors={SCRIM}
              style={[styles.topScrim, { paddingTop: topPadding }]}
              pointerEvents="box-none"
            >
              <View style={styles.topRow}>
                <TouchableOpacity style={styles.backButton} onPress={close} activeOpacity={0.7}>
                  <ArrowBackIcon size={25} />
                </TouchableOpacity>
                <View style={styles.titleBlock} pointerEvents="none">
                  <Text size={14.5} color={WHITE} numberOfLines={1} style={styles.titleText}>
                    {title}
                  </Text>
                  {request.artist ? (
                    <Text
                      size={11.5}
                      color={WHITE_70}
                      numberOfLines={1}
                      style={styles.subtitleText}
                    >
                      {request.artist}
                    </Text>
                  ) : null}
                </View>
                <TopChip
                  label={formatRate(rate)}
                  onPress={() => setPanel(panel === 'speed' ? null : 'speed')}
                />
                {canSwitchQuality ? (
                  <TopChip
                    label={currentQualityLabel}
                    onPress={() => setPanel(panel === 'quality' ? null : 'quality')}
                  />
                ) : null}
              </View>
            </LinearGradient>

            <LinearGradient
              colors={SCRIM_BOTTOM}
              style={[styles.bottomScrim, { paddingBottom: bottomPadding }]}
              pointerEvents="box-none"
            >
              <View style={styles.transport}>
                <TouchableOpacity
                  style={styles.transportButton}
                  onPress={togglePlay}
                  activeOpacity={0.7}
                >
                  <Icon name={paused ? 'play' : 'pause'} size={22} color={WHITE} />
                </TouchableOpacity>
                <Text size={11} color="rgba(255,255,255,0.9)" style={styles.timeText}>
                  {formatTime(position)}
                </Text>
                <Slider
                  style={styles.slider}
                  value={duration > 0 ? Math.min(position, duration) : 0}
                  minimumValue={0}
                  maximumValue={duration > 0 ? duration : 1}
                  step={0.1}
                  minimumTrackTintColor={WHITE}
                  maximumTrackTintColor={WHITE_28}
                  thumbTintColor={WHITE}
                  onSlidingStart={() => {
                    slidingRef.current = true
                  }}
                  onValueChange={(value) => {
                    positionRef.current = value
                    setPosition(value)
                  }}
                  onSlidingComplete={(value) => {
                    slidingRef.current = false
                    positionRef.current = value
                    setPosition(value)
                    videoRef.current?.seek(value)
                  }}
                />
                <Text size={11} color="rgba(255,255,255,0.9)" style={styles.timeText}>
                  {formatTime(duration)}
                </Text>
                <TouchableOpacity
                  style={styles.transportButton}
                  onPress={toggleFullscreen}
                  activeOpacity={0.7}
                >
                  <FullscreenIcon exit={landscape} />
                </TouchableOpacity>
              </View>
            </LinearGradient>
          </View>
        ) : null}

        {panel ? (
          <Pressable style={styles.sheetMask} onPress={() => setPanel(null)}>
            <Pressable
              style={[styles.sheet, { paddingBottom: bottomInset + 20 }]}
              onPress={() => {}}
            >
              <View style={styles.sheetHandle} />
              <Text size={13} color={WHITE_70} style={styles.sheetTitle}>
                {panel === 'speed' ? '播放速度' : '清晰度'}
              </Text>
              {panel === 'speed' ? (
                <>
                  <View style={styles.optionWrap}>
                    {MV_SPEEDS.map((speed) => (
                      <OptionChip
                        key={speed}
                        label={formatRate(speed)}
                        selected={rate === speed}
                        onPress={() => {
                          setRate(speed)
                          setPanel(null)
                        }}
                      />
                    ))}
                  </View>
                  <Text size={12} color={WHITE_70} style={styles.sheetTitle}>
                    长按画面临时倍速（松手恢复）
                  </Text>
                  <View style={styles.optionWrap}>
                    {MV_HOLD_SPEEDS.map((speed) => (
                      <OptionChip
                        key={speed}
                        label={formatRate(speed)}
                        selected={holdSpeed === speed}
                        onPress={() => {
                          setHoldSpeed(speed)
                          saveMvPlayerPrefs({ holdSpeed: speed })
                        }}
                      />
                    ))}
                  </View>
                </>
              ) : (
                <View style={styles.optionWrap}>
                  {qualities.map((quality) => (
                    <OptionChip
                      key={quality.resolution}
                      label={quality.label}
                      selected={resolution === quality.resolution}
                      onPress={() => {
                        void switchQuality(quality.resolution)
                      }}
                    />
                  ))}
                </View>
              )}
            </Pressable>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#000',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
  gestureLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  chrome: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },
  topScrim: {
    paddingHorizontal: 6,
    paddingBottom: 26,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flexShrink: 1,
    flexGrow: 1,
    paddingLeft: 2,
    paddingRight: 10,
  },
  titleText: {
    fontWeight: '600',
  },
  subtitleText: {
    marginTop: 2,
  },
  topChip: {
    marginLeft: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.8)',
  },
  topChipText: {
    fontWeight: '700',
  },
  bottomScrim: {
    paddingHorizontal: 6,
    paddingTop: 30,
  },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  transportButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeText: {
    minWidth: 34,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  slider: {
    flexGrow: 1,
    flexShrink: 1,
    height: 40,
    marginHorizontal: 4,
  },
  centerPlayWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPlay: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
    backgroundColor: 'rgba(0,0,0,0.42)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.32)',
  },
  holdBadge: {
    position: 'absolute',
    top: '18%',
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetMask: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: '#151517',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginBottom: 12,
  },
  sheetTitle: {
    marginBottom: 10,
  },
  optionWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  optionChip: {
    minWidth: 52,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 15,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  optionChipSelected: {
    backgroundColor: WHITE,
  },
  optionChipText: {
    fontWeight: '600',
  },
})
