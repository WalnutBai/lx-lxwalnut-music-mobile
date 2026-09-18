/**
 * 播放详情背景「界面调试」—— 可视化拖拽编辑器（`playDetail.bgTuneDebug`）。
 *
 * 需求原话：「在开启界面调试时，我将进入一个完全全新的界面。在这个界面中，我应该能看到每个
 * 界面效果的分隔线，并且可以拖动这些分隔线来修改它们的界面效果……我不仅能调每个区间的阈值
 * 百分比，还能拖动它们的渲染区」。
 *
 * 所以这里做两件事，都落在同一根「屏幕纵向轴」上（0% = 屏幕顶，100% = 屏幕底，
 * 与 `LinearGradient` 的 offset 完全同构）：
 *
 * 1. **分隔线**：`gradient` 里每一档 `pos` 画成一条可上下拖的横线 →
 *    改的是「该档的阈值百分比」（`moveStop`，夹在左右邻居之间，保证单调不减）；
 * 2. **渲染区**：相邻两档之间的虚线框，整块可拖 →
 *    改的是「这一段渲染区整体在屏幕上的位置」（`moveInterval`，两端一起平移、
 *    分档比例不变，位移受左右余量约束）。
 *
 * ⚠️ 拖拽**不写设置**：`updateSetting` 每次都会把整份设置异步落盘（无防抖），
 * 逐帧写会卡顿且伤闪存。所以拖拽期间只写 `core/bgTuneDebug.ts` 的内存预览值，
 * 由 `GradientBackground` 订阅它做实时预览；松手时才一次性落盘并清空预览。
 *
 * 覆盖层本身是**透明**的（只有细线和标签），这样拖动时能直接看到下面真实的背景效果 ——
 * 这是「所见即所得」的前提。
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import Clipboard from '@react-native-clipboard/clipboard'
import { useSettingValue } from '@/store/setting/hook'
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

/** 分隔线的触摸热区高度：视觉上只有 1px，但要 44px 才抓得住 */
const LINE_HIT = 44
/** 渲染区（两线之间的虚线框）至少要留这么高才画得出来、抓得住 */
const BAND_MIN_H = 14
/** 顶部控制条的高度 */
const BAR_H = 46
/** 底部控制条：要放两行（档位计数/按钮 + 拖动提示），所以比顶部条高 */
const BAR_H_BOTTOM = 64
/**
 * 渲染区要至少这么高才画里面的「+」按钮。
 *
 * 按钮本身 20px 高、上边距 4px，塞进一个比它矮的虚线框里会**溢出到下一条分隔线上** ——
 * 间距被拖小的时候满屏都是互相压着的按钮，根本点不准。矮于此值就不画，
 * 用户仍可用底栏的「加档」（它自动落在跨度最大的区间）。
 */
const BAND_ADD_MIN_H = 40

/** 颜色 token 是不是可直接当色块显示的字面色（`raw`/`auto`/`shield` 是派生 token，不是色值） */
const isLiteralColor = (token: string) => /^#|^rgb/i.test((token ?? '').trim())

interface Props {
  /** 退出调试界面（父级负责把 `playDetail.bgTuneDebug` 置回 false） */
  onClose: () => void
}

export default ({ onClose }: Props) => {
  const t = useI18n()
  const theme = useTheme()
  const tune = useSettingValue('playDetail.bgTune')

  /** 当前编辑哪一层：⑤ 主渐变 还是 ⑥ 内容护盾 */
  const [layer, setLayer] = useState<BgTuneGradientKey>('gradient')
  /** 纵向轨道的实测高度（= 渐变实际覆盖的高度），首帧为 0，量到才画线 */
  const [trackH, setTrackH] = useState(0)
  /**
   * 真正可被分隔线/虚线框占用的**纵向**高度 = 根高度 − 顶栏 − 底栏。
   *
   * ⚠️ 2026-09-18 用户截图发现：**顶栏内**会被画一根横向分隔线（位置 34% × trackH），
   * 把右上「退出」按钮的右半截压成不可达点。根因是 `trackH` 量的是根 View 的全屏高，
   * 而分隔线按 `top = pos * trackH` 排，会越过顶栏挤进去。
   *
   * 修法：分隔线只用 `trackUsableH = trackH − BAR_H − BAR_H_BOTTOM`，把 0/1 锚在
   * 「顶栏下沿 → 底栏上沿」这段纯空白带里，顶栏/底栏**永远不会被分隔线覆盖**。
   * 顶栏的「退出 / 预览」、底栏的「加档 / 复制 / 重置 / 计数 / 提示」全部回到可达区。
   */
  const trackUsableH = trackH > 0 ? trackH - BAR_H - BAR_H_BOTTOM : 0
  /**
   * 预览模式：把调试 UI 全部收起来，只留一个「回到面板」按钮。
   *
   * 需求原话：「如果在开启界面调试的时候打开预览，就清空一切；再次点击预览，则回到面板。
   * 否则的话基本看不到怎么跳」—— 分隔线、虚线框、标签、上下两条控制条叠在背景上，
   * 背景本身的变化反而看不出来了。所以要有一个「什么都不挡」的状态。
   */
  const [previewing, setPreviewing] = useState(false)

  const stops = tune[layer]

  /*
    拖拽回调全部从 ref 取「最新值」：PanResponder 是 useMemo 建一次的，
    闭包会锁死创建那一刻的 state/props，直接读会拿到过期数据（表现是「拖到一半就卡住」）。
  */
  const tuneRef = useRef(tune)
  tuneRef.current = tune
  const trackHRef = useRef(trackH)
  trackHRef.current = trackH
  const layerRef = useRef(layer)
  layerRef.current = layer
  const stopsRef = useRef(stops)
  stopsRef.current = stops

  /** 一次拖拽开始时的色档快照 —— 位移始终相对它计算，避免逐帧累加导致的漂移 */
  const dragStartRef = useRef<BgTuneStop[]>([])
  /** 本次拖拽算出的最新参数，松手时用它落盘 */
  const latestRef = useRef<BgTuneParams | null>(null)

  // 调试界面卸载时一定要清掉预览，否则会留着一个「幽灵覆盖值」把设置里的值永久遮住
  useEffect(() => () => { setBgTunePreview(null) }, [])

  /** 拖拽中：只写内存预览，不落盘 */
  const preview = useCallback((next: BgTuneParams) => {
    latestRef.current = next
    setBgTunePreview(next)
  }, [])

  /** 松手：落盘并清掉预览（两者数值相同，画面不跳） */
  const flush = useCallback(() => {
    const next = latestRef.current
    latestRef.current = null
    setBgTunePreview(null)
    if (next) updateSetting({ 'playDetail.bgTune': next })
  }, [])

  /** 给第 index 档建一个「拖动分隔线」的手势 */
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
          // 用 gesture.dy（本次手势累计位移）而不是绝对坐标：不需要知道轨道的窗口偏移，
          // 也不会被状态栏 / 刘海等 inset 影响。
          const next = moveStop(base, index, base[index].pos + gesture.dy / h)
          preview({ ...tuneRef.current, [layerRef.current]: next } as BgTuneParams)
        },
        onPanResponderRelease: flush,
        onPanResponderTerminate: flush,
      }),
    [flush, preview]
  )

  /** 给第 index 段区间建一个「整段平移」的手势 */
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

  /*
    手势实例按「档数」缓存：档数不变就不重建（重建会让正在进行的拖拽丢失 responder）。
    依赖里放 stops.length 而不是 stops —— stops 每帧都是新数组，放进去等于每帧重建。
  */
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
    // 重置 = 回到默认模糊界面的精确复刻（cloneOriginalTune），
    // 与「默认参数调试」初值一致；「填入默认模糊预设」也回到同一套起点。
    const next = { ...cloneOriginalTune(), enabled: true }
    updateSetting({ 'playDetail.bgTune': next })
  }, [])

  const enableTune = useCallback(() => {
    updateSetting({ 'playDetail.bgTune': { ...tuneRef.current, enabled: true } })
  }, [])

  /**
   * 一键复制当前配置 —— 把整份 `playDetail.bgTune` 导出成格式化 JSON 放进剪贴板，
   * 用户直接粘到聊天里发出去即可，不用截图或手抄 30 多个数值。
   *
   * 从 store **同步**读（`updateSetting` 内部就是 `state.setting = newSetting`），
   * 这样和参数面板里的实现完全一致，也不用纠结「ref 与 hook 哪个更新」。
   *
   * `Clipboard.setString` 是**同步** API（返回 `void`），所以用同步 try/catch ——
   * 对它 `await` 抓不到任何异常。
   */
  const copyTune = useCallback(() => {
    try {
      Clipboard.setString(formatBgTune(settingState.setting['playDetail.bgTune']))
      toast(t('play_detail_bg_tune_copy_success'))
    } catch {
      toast(t('play_detail_bg_tune_copy_failed'))
    }
  }, [t])

  /**
   * 从剪贴板导入参数；保留当前 enabled，避免粘贴配置时意外退出参数调试。
   */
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

  /**
   * 把「当前层的新档位数组」写进设置。
   *
   * 增删档是**一次性动作**（不是逐帧拖拽），所以直接 `updateSetting` 落盘，不必走内存预览。
   * `addStop` / `removeStop` 做不到时会**原样返回同一个数组引用**，用 `===` 就能判出空操作 ——
   * 否则会白白落盘一次整份设置。
   */
  const applyStops = useCallback((next: BgTuneStop[]) => {
    if (next === stopsRef.current) return
    updateSetting({
      'playDetail.bgTune': { ...tuneRef.current, [layerRef.current]: next } as BgTuneParams,
    })
  }, [])

  /** 在指定区间里插一档 —— 该区间被拆成两段，画面不变（见 addStop 的注释） */
  const insertStop = useCallback(
    (interval: number) => {
      applyStops(addStop(stopsRef.current, interval))
    },
    [applyStops]
  )

  /** 在跨度最大的区间插一档 */
  const appendStop = useCallback(() => {
    applyStops(addStop(stopsRef.current))
  }, [applyStops])

  /** 删掉某一档 —— 相邻两个区间合并成一个，画面会变 */
  const deleteStop = useCallback(
    (index: number) => {
      applyStops(removeStop(stopsRef.current, index))
    },
    [applyStops]
  )

  const canAddStop = stops.length < MAX_STOPS
  const canRemoveStop = stops.length > MIN_STOPS

  const handleLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      const h = Math.round(event.nativeEvent.layout.height)
      setTrackH((prev) => (prev === h ? prev : h))
    },
    []
  )

  /** 轨道上 0/25/50/75/100% 的刻度，帮用户对「阈值百分比」有直观参照 */
  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1], [])

  return (
    <View
      /*
        调试根层始终透明：它只负责接住手势，不能再给背景额外盖一块全屏半透明平面。
        顶部/底部控制条各自有背景，分隔线和标签也有自己的颜色，足够保证可读性。
        预览时更必须是纯透明，否则会把「调试层」误当成背景蒙版的一部分。
      */
      style={styles.root}
      onLayout={handleLayout}
      /*
        把散落的触摸全部吃掉，避免「调试界面」背后的播放详情控件被误触。
        子节点（分隔线 / 渲染区 / 按钮）比它更深，RN 的 responder 协商是「深的先问」，
        所以它们照常拿到手势。
      */
      onStartShouldSetResponder={() => true}
    >
      {/*
        ---------------- 顶部控制条 ----------------

        只放「层切换 + 预览 + 退出」。原来这里还有「界面调试」标题，
        加上两个胶囊和两个按钮之后，在窄屏（或用户放大系统字体）下会把按钮压扁到点不中 ——
        标题的信息量最低，删掉它换空间。

        预览模式下整条收起，只在**原「退出调试」的位置**留一个「回到面板」按钮：
        位置不变，用户不会找不到回来的路。
      */}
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
          <View style={[styles.barBg, { backgroundColor: theme['c-main-background'] }]} pointerEvents="none" />
          {/* ⑥ 内容护盾图层已整层删除（2026-09-19），这里只剩 ⑤ 主渐变一层可选 */}
          <LayerChip
            label={t('play_detail_bg_tune_debug_layer_gradient')}
            active={layer === 'gradient'}
            onPress={() => setLayer('gradient')}
          />
          <View style={styles.barSpacer} />
          <Button onPress={() => setPreviewing(true)}>
            <View style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}>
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

      {/*
        未开启参数调试时给一个一键开启，否则用户会以为「拖了没反应」。
        预览模式下一并收起（它也算调试 UI），回到面板就能看到。
      */}
      {!previewing && !tune.enabled ? (
        <View style={styles.warnRow}>
          <Text style={[styles.warnText, { color: theme['c-font'] }]}>{t('play_detail_bg_tune_debug_disabled')}</Text>
          <Button onPress={enableTune}>
            <View style={[styles.smallBtn, { borderColor: theme['c-primary'] }]}>
              <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                {t('play_detail_bg_tune_debug_enable')}
              </Text>
            </View>
          </Button>
        </View>
      ) : null}

      {/* 预览模式：刻度 / 分隔线 / 虚线框 / 标签全部不渲染 —— 这就是「清空一切」 */}
      {!previewing && trackH > 0 ? (
        <>
          {/*
            刻度：0 / 25 / 50 / 75 / 100%。
            ⚠️ 线与其标签必须是**两个独立的绝对定位节点**，不能把标签嵌在线的 View 里 ——
            线的 View 只有 1px 高、标签要往上溢出 13px，Android 的 ViewGroup 会把溢出的标签裁掉。
          */}
          {ticks.map((p) => (
            <Fragment key={`tick-${p}`}>
              <View style={[styles.tick, { top: BAR_H + p * trackUsableH }]} pointerEvents="none" />
              <View style={[styles.tickLabel, { top: BAR_H + p * trackUsableH - 13 }]} pointerEvents="none">
                <Text style={[styles.tickText, { color: theme['c-font'] }]}>
                  {`${Math.round(p * 100)}%`}
                </Text>
              </View>
            </Fragment>
          ))}

          {/*
            渲染区（两档之间的虚线框）—— 整块可拖（整段平移）；
            右上角的 `+` 把这一区再拆成两段（= 新增一片区域），拆分本身不改变画面。
          */}
          {stops.slice(0, -1).map((s, i) => {
            const top = BAR_H + s.pos * trackUsableH + LINE_HIT / 2
            const h = (stops[i + 1].pos - s.pos) * trackUsableH - LINE_HIT
            if (h < BAND_MIN_H) return null
            return (
              <View
                key={`band-${layer}-${i}`}
                {...bandPans[i]?.panHandlers}
                style={[
                  styles.band,
                  { top, height: h, borderColor: theme['c-primary'] },
                ]}
              >
                {/* 同 tickLabel：`pointerEvents` 给 View，不能直接传给 Text（TextProps 无此字段） */}
                <View pointerEvents="none">
                  <Text style={[styles.bandText, { color: theme['c-primary'] }]}>
                    {`↕ ${i}–${i + 1}`}
                  </Text>
                </View>
                {/*
                  ⚠️ 只在虚线框足够高时才画「+」：按钮 20px 高 + 上边距 4px，
                  塞进比它矮的框里会**溢出到下一条分隔线上** —— 间距被拖小之后满屏都是
                  互相压着的按钮，根本点不准。矮于此值就靠底栏的「加档」兜底
                  （它自动落在跨度最大的区间）。
                */}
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

          {/*
            分隔线（拖动改该档的阈值百分比）。

            ⚠️ 首档（0%）与末档（100%）**刻意不给手势**：它们的 pos 被 `getStopBounds` 永久夹在
            0 与 1，本来就动不了；而热区是 44px 高的居中块，画在 pos=0 时有一半在屏幕外，
            在 Android 上会变成一块「半截抓不住」的把手，反而让人以为手势坏了。
            它们只作为位置参照渲染（线和数值标签照常显示）。
          */}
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
                {/*
                  ⚠️ 这一行**不能**加 `pointerEvents="none"` —— 里面的 `×` 要能接到触摸。
                  其余子节点（色块 / 数值标签）各自声明了 none，于是触摸会落到本行的手势热区上，
                  拖动照常工作。
                */}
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

      {/* ---------------- 底部控制条 ---------------- */}
      {/*
        底部控制条：第一行是「档位计数 + 加档 + 复制 + 粘贴 + 重置」，第二行是拖动提示。
        做成两行是因为一行塞不下（窄屏上会互相挤压、文字被截断）。
        预览模式整条收起。
      */}
      {!previewing ? (
        <View style={[styles.bar, styles.barBottom, styles.barColumn]}>
          <View style={[styles.barBg, { backgroundColor: theme['c-main-background'] }]} pointerEvents="none" />
          <View style={styles.barRow}>
            <Text style={[styles.barCount, { color: theme['c-font'] }]}>
              {t('play_detail_bg_tune_count', { num: stops.length, zone: stops.length - 1 })}
            </Text>
            <View style={styles.barSpacer} />
            {canAddStop ? (
              <Button onPress={appendStop}>
                <View style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}>
                  <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                    {t('play_detail_bg_tune_debug_add_stop')}
                  </Text>
                </View>
              </Button>
            ) : null}
            {/* 一键把整份参数导出成 JSON，粘出去就能复现当前观感 */}
            <Button onPress={copyTune}>
              <View style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}>
                <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}>
                  {t('play_detail_bg_tune_debug_copy')}
                </Text>
              </View>
            </Button>
            <Button onPress={pasteTune}>
              <View style={[styles.smallBtn, styles.smallBtnGap, { borderColor: theme['c-primary'] }]}> 
                <Text style={[styles.smallBtnText, { color: theme['c-primary'] }]}> 
                  {t('play_detail_bg_tune_paste')}
                </Text>
              </View>
            </Button>
            {/*
              重置 = 回到当前播放详情页的默认模糊参数（`cloneOriginalTune`），
              不是另一套参考 APK 参数；「填入默认模糊预设」和「重置」都回到同一个真实起点。
              文案从「复位参考预设」缩成「重置」：省下约 48px 宽度，
              正是这一行挤爆的元凶之一。
            */}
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

/** 顶部的层切换胶囊 */
const LayerChip = ({ label, active, onPress }: { label: string, active: boolean, onPress: () => void }) => {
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
    // 压在所有内容之上：它是 PageContent children 的最后一个，保留 zIndex 即可。
    //
    // ⚠️ 不要给这个全屏透明层设置 elevation：Android 会为 elevated View 建立独立
    // 的矩形合成层/阴影边界。开启界面调试时，截图里就会出现中间浅矩形与左右深色
    // 竖矩形；它们不是背景蒙版，而是这个调试层的高程合成边界。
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
  /** 底部条要放两行，所以比顶部条高（覆盖掉 styles.bar 的 height） */
  barBottom: { bottom: 0, height: BAR_H_BOTTOM },
  /** 竖排变体（底部条用） */
  barColumn: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 4,
  },
  /** 竖排里的一行 */
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  /** 控制条的半透明底：不遮住背景，同时保证文字可读 */
  barBg: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.9,
  },
  /**
   * 预览模式下唯一的按钮：摆在原来「退出调试」的位置（右上角、顶栏高度内），
   * 位置不变，用户不会找不到回来的路。
   */
  previewBtn: {
    position: 'absolute',
    top: 0,
    right: 10,
    height: BAR_H,
    justifyContent: 'center',
  },
  barCount: { fontSize: 11, flexShrink: 0 },
  barSpacer: { flexGrow: 1, flexShrink: 1 },
  /**
   * ⚠️ `flexShrink: 0` 不能省 —— 这是「功能挤压、基本调不了」的直接原因。
   *
   * 外层的 `barRow` / `bar` 都是 `flexShrink: 1`，而按钮默认也是**可收缩**的：
   * 一旦这一行放不下（窄屏、或用户把系统字体调大），RN 会把**每个按钮一起压扁** ——
   * 文字被截断、触摸区缩成点不中的窄条。宁可让它溢出，也不要被压成没法点。
   */
  smallBtn: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
  },
  /** 两个小按钮并排时的间距 —— 外层是 Pressable，间距得加在内层 View 上 */
  smallBtnGap: { marginRight: 6 },
  smallBtnText: { fontSize: 12 },
  /** 层切换胶囊：同样不许被压缩 */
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
  /**
   * 刻度标签的容器：独立绝对定位（top 由行内 style 给），**不嵌在 1px 高的刻度线里** ——
   * 嵌进去的话标签要向上溢出 13px，Android 的 ViewGroup 会把它裁掉。
   *
   * 用 View 包一层、把 `pointerEvents` 给 View，而不是直接传给 Text：
   * `@/components/common/Text` 的 `TextProps` 没有这个字段（直接传会报 TS2322）。
   */
  tickLabel: {
    position: 'absolute',
    left: 2,
  },
  tickText: {
    fontSize: 9,
    opacity: 0.6,
  },
  /*
    渲染区本身不绘制任何边框或底色，只负责提供整屏宽度的透明拖拽热区。
    之前用闭合虚线框表达区间，会让大区间看起来像悬浮在背景上的割裂矩形；
    现在只保留中央的低存在感标签和独立的分隔线，背景始终从左到右连续铺满。
  */
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandText: { fontSize: 10, opacity: 0.85 },
  /** 渲染区右上角的「+」：把这个区域再拆成两段 */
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
  /**
   * 分隔线这一行：**色块 + 数值标签靠左，`×` 靠右**。
   *
   * 原来标签是靠右的，而渲染区右上角的「+」也在右侧 —— 两者只能靠垂直方向错开，
   * 一旦两档被拖近就互相压住。分到两侧之后水平方向就分开了，怎么拖都不会叠。
   *
   * `paddingLeft: 26` 是为了让开左侧的刻度标签（`tickLabel` 在 `left: 2`，最宽约 24px）。
   */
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
  /** 数值标签：允许被压缩（配 `numberOfLines={1}` 截断），免得把右边的 `×` 挤出屏幕 */
  chip: {
    flexShrink: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 3,
    opacity: 0.92,
  },
  chipText: { fontSize: 10 },
  /**
   * 档位行尾的「×」（删除该档）/ 渲染区里的「+」（拆分该区）—— 小方按钮。
   * ⚠️ 触摸目标只有 20px，比推荐的 44px 小；但这里周围没有别的可点元素、
   * 且必须塞进 44px 高的档位行里，权衡后取 20px。
   */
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
