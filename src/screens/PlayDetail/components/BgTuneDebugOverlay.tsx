import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import Clipboard from '@react-native-clipboard/clipboard'
import { useBgTune } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { setBgTunePreview } from '@/core/bgTuneDebug'
import {
  addStop,
  cloneOriginalTune,
  formatBgTune,
  MAX_STOPS,
  MIN_STOPS,
  moveInterval,
  moveStop,
  parseBgTune,
  removeStop,
  type BgTuneGradientKey,
  type BgTuneParams,
  type BgTuneStop,
} from '@/core/bgTune'

const LINE_HIT = 44
const BAND_MIN_H = 14
const BAR_H = 46
const BAR_H_BOTTOM = 64
const BAND_ADD_MIN_H = 40

const isLiteralColor = (token: string) => /^#|^rgb/i.test((token ?? '').trim())

interface Props {
  onClose: () => void
}

export default ({ onClose }: Props) => {
  const t = useI18n()
  const theme = useTheme()
  const tune = useBgTune()

  const [layer, setLayer] = useState<BgTuneGradientKey>('gradient')
  const [trackH, setTrackH] = useState(0)
  const trackUsableH = trackH > 0 ? trackH - BAR_H - BAR_H_BOTTOM : 0
  const [previewing, setPreviewing] = useState(false)

  const stops = tune[layer]

  const tuneRef = useRef(tune)
  tuneRef.current = tune
  const trackHRef = useRef(trackH)
  trackHRef.current = trackH
  const layerRef = useRef(layer)
  layerRef.current = layer
  const stopsRef = useRef(stops)
  stopsRef.current = stops

  const dragStartRef = useRef<BgTuneStop[]>([])
  const latestRef = useRef<BgTuneParams | null>(null)

  useEffect(
    () => () => {
      setBgTunePreview(null)
    },
    []
  )

  const preview = useCallback((next: BgTuneParams) => {
    latestRef.current = next
    setBgTunePreview(next)
  }, [])

  const flush = useCallback(() => {
    const next = latestRef.current
    latestRef.current = null
    setBgTunePreview(null)
    if (next) updateSetting({ 'playDetail.bgTune': next })
  }, [])

  const makeStopPan = useCallback(
    (index: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStartRef.current = stopsRef.current.map((s) => ({ ...s }))
        },
        onPanResponderMove: (_evt, gesture) => {
          const h = trackHRef.current
          if (!h) return
          const base = dragStartRef.current
          if (index >= base.length) return
          const next = moveStop(base, index, base[index].pos + gesture.dy / h)
          preview({ ...tuneRef.current, [layerRef.current]: next } as BgTuneParams)
        },
        onPanResponderRelease: flush,
        onPanResponderTerminate: flush,
      }),
    [flush, preview]
  )

  const makeBandPan = useCallback(
    (index: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStartRef.current = stopsRef.current.map((s) => ({ ...s }))
        },
        onPanResponderMove: (_evt, gesture) => {
          const h = trackHRef.current
          if (!h) return
          const base = dragStartRef.current
          if (index + 1 >= base.length) return
          const next = moveInterval(base, index, gesture.dy / h)
          preview({ ...tuneRef.current, [layerRef.current]: next } as BgTuneParams)
        },
        onPanResponderRelease: flush,
        onPanResponderTerminate: flush,
      }),
    [flush, preview]
  )

  const stopPans = useMemo(
    () => stops.map((_s, i) => makeStopPan(i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [makeStopPan, stops.length, layer]
  )
  const bandPans = useMemo(
    () => stops.slice(0, -1).map((_s, i) => makeBandPan(i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [makeBandPan, stops.length, layer]
  )

  const resetToReference = useCallback(() => {
    const next = { ...cloneOriginalTune(), enabled: true }
    updateSetting({ 'playDetail.bgTune': next })
  }, [])

  const enableTune = useCallback(() => {
    updateSetting({ 'playDetail.bgTune': { ...tuneRef.current, enabled: true } })
  }, [])

  const copyTune = useCallback(() => {
    try {
      Clipboard.setString(formatBgTune(settingState.setting['playDetail.bgTune']))
      toast(t('play_detail_bg_tune_copy_success'))
    } catch {
      toast(t('play_detail_bg_tune_copy_failed'))
    }
  }, [t])

  const pasteTune = useCallback(async () => {
    try {
      const imported = parseBgTune(await Clipboard.getString())
      const current = settingState.setting['playDetail.bgTune']
      updateSetting({ 'playDetail.bgTune': { ...imported, enabled: current.enabled } })
      toast(t('play_detail_bg_tune_paste_success'))
    } catch {
      toast(t('play_detail_bg_tune_paste_failed'))
    }
  }, [t])

  const applyStops = useCallback((next: BgTuneStop[]) => {
    if (next === stopsRef.current) return
    updateSetting({
      'playDetail.bgTune': { ...tuneRef.current, [layerRef.current]: next } as BgTuneParams,
    })
  }, [])

  const insertStop = useCallback(
    (interval: number) => {
      applyStops(addStop(stopsRef.current, interval))
    },
    [applyStops]
  )

  const appendStop = useCallback(() => {
    applyStops(addStop(stopsRef.current))
  }, [applyStops])

  const deleteStop = useCallback(
    (index: number) => {
      applyStops(removeStop(stopsRef.current, index))
    },
    [applyStops]
  )

  const canAddStop = stops.length < MAX_STOPS
  const canRemoveStop = stops.length > MIN_STOPS

  const handleLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    const h = Math.round(event.nativeEvent.layout.height)
    setTrackH((prev) => (prev === h ? prev : h))
  }, [])

  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1], [])

  return (
    <View style={styles.root} onLayout={handleLayout} onStartShouldSetResponder={() => true}>
      {previewing ? (
        <View style={styles.previewBtn}>
          <Button onPress={() => setPreviewing(false)}>
            <View
              style={[
                styles.smallBtn,
                { borderColor: theme['c-primary'], backgroundColor: theme['c-main-background'] },
              ]}
            >
              <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                {t('play_detail_bg_tune_debug_preview_exit')}
              </Text>
            </View>
          </Button>
        </View>
      ) : (
        <View style={[styles.bar, styles.barTop]}>
          <View
            style={[styles.barBg, { backgroundColor: theme['c-main-background'] }]}
            pointerEvents="none"
          />
          <LayerChip
            label={t('play_detail_bg_tune_debug_layer_gradient')}
            active={layer === 'gradient'}
            onPress={() => setLayer('gradient')}
          />
          <View style={styles.barSpacer} />
          <Button onPress={() => setPreviewing(true)}>
            <View
              style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}
            >
              <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                {t('play_detail_bg_tune_debug_preview')}
              </Text>
            </View>
          </Button>
          <Button onPress={onClose}>
            <View style={[styles.smallBtn, { borderColor: theme['c-primary'] }]}>
              <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                {t('play_detail_bg_tune_debug_exit')}
              </Text>
            </View>
          </Button>
        </View>
      )}

      {!previewing && !tune.enabled ? (
        <View style={styles.warnRow}>
          <Text style={[styles.warnText, { color: theme['c-font'] }]}>
            {t('play_detail_bg_tune_debug_disabled')}
          </Text>
          <Button onPress={enableTune}>
            <View style={[styles.smallBtn, { borderColor: theme['c-primary'] }]}>
              <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                {t('play_detail_bg_tune_debug_enable')}
              </Text>
            </View>
          </Button>
        </View>
      ) : null}

      {!previewing && trackH > 0 ? (
        <>
          {ticks.map((p) => (
            <Fragment key={`tick-${p}`}>
              <View style={[styles.tick, { top: BAR_H + p * trackUsableH }]} pointerEvents="none" />
              <View
                style={[styles.tickLabel, { top: BAR_H + p * trackUsableH - 13 }]}
                pointerEvents="none"
              >
                <Text style={[styles.tickText, { color: theme['c-font'] }]}>
                  {`${Math.round(p * 100)}%`}
                </Text>
              </View>
            </Fragment>
          ))}

          {stops.slice(0, -1).map((s, i) => {
            const top = BAR_H + s.pos * trackUsableH + LINE_HIT / 2
            const h = (stops[i + 1].pos - s.pos) * trackUsableH - LINE_HIT
            if (h < BAND_MIN_H) return null
            return (
              <View
                key={`band-${layer}-${i}`}
                {...bandPans[i]?.panHandlers}
                style={[styles.band, { top, height: h, borderColor: theme['c-primary'] }]}
              >
                <View pointerEvents="none">
                  <Text style={[styles.bandText, { color: theme['c-primary'] }]}>
                    {`↕ ${i}–${i + 1}`}
                  </Text>
                </View>
                {canAddStop && h >= BAND_ADD_MIN_H ? (
                  <View style={styles.bandAddBtn}>
                    <Button onPress={() => insertStop(i)}>
                      <View style={[styles.miniBtn, { borderColor: theme['c-primary'] }]}>
                        <Text style={[styles.miniBtnText, { color: theme['c-primary'] }]}>+</Text>
                      </View>
                    </Button>
                  </View>
                ) : null}
              </View>
            )
          })}

          {stops.map((stop, i) => {
            const accent = isLiteralColor(stop.color) ? stop.color : theme['c-primary']
            const draggable = i > 0 && i < stops.length - 1
            return (
              <View
                key={`line-${layer}-${i}`}
                {...(draggable ? stopPans[i]?.panHandlers : null)}
                style={[styles.lineHit, { top: BAR_H + stop.pos * trackUsableH - LINE_HIT / 2 }]}
              >
                <View style={[styles.line, { backgroundColor: accent }]} pointerEvents="none" />
                <View style={styles.lineRow}>
                  <View style={[styles.swatch, { backgroundColor: accent }]} pointerEvents="none" />
                  <View
                    style={[styles.chip, { backgroundColor: theme['c-main-background'] }]}
                    pointerEvents="none"
                  >
                    <Text style={[styles.chipText, { color: theme['c-font'] }]} numberOfLines={1}>
                      {`#${i} ${stop.color}  α${stop.alpha.toFixed(3)}  ${(stop.pos * 100).toFixed(1)}%`}
                    </Text>
                  </View>
                  {canRemoveStop ? (
                    <Button onPress={() => deleteStop(i)}>
                      <View style={[styles.miniBtn, { borderColor: theme['c-primary'] }]}>
                        <Text style={[styles.miniBtnText, { color: theme['c-primary'] }]}>×</Text>
                      </View>
                    </Button>
                  ) : null}
                </View>
              </View>
            )
          })}
        </>
      ) : null}

      {!previewing ? (
        <View style={[styles.bar, styles.barBottom, styles.barColumn]}>
          <View
            style={[styles.barBg, { backgroundColor: theme['c-main-background'] }]}
            pointerEvents="none"
          />
          <View style={styles.barRow}>
            <Text style={[styles.barCount, { color: theme['c-font'] }]}>
              {t('play_detail_bg_tune_count', { num: stops.length, zone: stops.length - 1 })}
            </Text>
            <View style={styles.barSpacer} />
            {canAddStop ? (
              <Button onPress={appendStop}>
                <View
                  style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}
                >
                  <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                    {t('play_detail_bg_tune_debug_add_stop')}
                  </Text>
                </View>
              </Button>
            ) : null}
            <Button onPress={copyTune}>
              <View
                style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}
              >
                <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                  {t('play_detail_bg_tune_debug_copy')}
                </Text>
              </View>
            </Button>
            <Button onPress={pasteTune}>
              <View
                style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}
              >
                <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                  {t('play_detail_bg_tune_paste')}
                </Text>
              </View>
            </Button>
            <Button onPress={resetToReference}>
              <View style={[styles.smallBtn, { borderColor: theme['c-primary'] }]}>
                <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                  {t('play_detail_bg_tune_debug_reset')}
                </Text>
              </View>
            </Button>
          </View>
          <Text style={[styles.hint, { color: theme['c-font'] }]}>
            {t('play_detail_bg_tune_debug_hint')}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

const LayerChip = ({
  label,
  active,
  onPress,
}: {
  label: string
  active: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  return (
    <Button onPress={onPress}>
      <View
        style={[
          styles.chipBtn,
          {
            borderColor: theme['c-primary'],
            backgroundColor: active ? theme['c-primary'] : 'transparent',
          },
        ]}
      >
        <Text
          style={[
            styles.chipBtnText,
            { color: active ? theme['c-primary-light-1000'] : theme['c-primary'] },
          ]}
        >
          {label}
        </Text>
      </View>
    </Button>
  )
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    //
    zIndex: 100,
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: BAR_H,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  barTop: { top: 0 },
  barBottom: { bottom: 0, height: BAR_H_BOTTOM },
  barColumn: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  barBg: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.9,
  },
  previewBtn: {
    position: 'absolute',
    top: 0,
    right: 10,
    height: BAR_H,
    justifyContent: 'center',
  },
  barCount: { fontSize: 11, flexShrink: 0 },
  barSpacer: { flexGrow: 1, flexShrink: 1 },
  smallBtn: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
  },
  smallBtnGap: { marginRight: 6 },
  smallBtnText: { fontSize: 12 },
  chipBtn: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    marginRight: 6,
  },
  chipBtnText: { fontSize: 11 },
  warnRow: {
    position: 'absolute',
    top: BAR_H + 6,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  warnText: { fontSize: 11, flexShrink: 1 },
  hint: { fontSize: 11, flexShrink: 1 },
  tick: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(128,128,128,0.25)',
  },
  tickLabel: {
    position: 'absolute',
    left: 2,
  },
  tickText: {
    fontSize: 9,
    opacity: 0.6,
  },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandText: { fontSize: 10, opacity: 0.85 },
  bandAddBtn: {
    position: 'absolute',
    right: 6,
    top: 4,
  },
  lineHit: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: LINE_HIT,
    justifyContent: 'center',
  },
  line: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 26,
    paddingRight: 4,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 2,
    marginRight: 4,
  },
  chip: {
    flexShrink: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 3,
    opacity: 0.92,
  },
  chipText: { fontSize: 10 },
  miniBtn: {
    marginLeft: 6,
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBtnText: { fontSize: 13, lineHeight: 15 },
})
