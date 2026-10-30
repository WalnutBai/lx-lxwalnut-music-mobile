/**
 * 播放详情背景「参数调试」（动态模板）—— `playDetail.bgTune` 的参数面板。
 *
 * 需求原话：「给这个项目做一个分级，由用户自己填参数，直到填到用户满意的效果为止……
 * 每一层都给我设置一个输入框，让我自己填参数……再来个模糊效果的调整……
 * 然后预设参数也要填上，不然的话，我不知道怎么缩进距离」。
 *
 * 所以这里把播放详情页「模糊渐变」实际使用的**全部可调量**摊开成显式输入框
 * （层结构见 `core/bgTune.ts` 顶部的 7 层对照表），每个框都**预填默认模糊界面的值** ——
 * 用户一进来就从实际默认样式开始调，不需要先手工复原默认画面。
 *
 * 三个开关的分工：
 * - `开启参数调试`：总开关，接管整条渲染链（`bgMaskStyle` 预设随即失效）；
 * - `开启界面调试`：叠一层可视化拖拽编辑器（`BgTuneDebugOverlay`），
 *   拖动分隔线改阈值百分比、拖动渲染区整段平移；
 * - 预设与配置按钮：`填入默认模糊预设`（一键回到当前默认模糊界面）、`清空`（7 层不透明度全部归零，
 *   保留颜色与位置）、`复制配置`（导出 JSON）和 `粘贴导入`（从剪贴板校验后回灌）。
 *
 * ⚠️ **整块面板在正常设置里默认不出现**（2026-09-18）：这些输入框属于「调功能」的量，
 * 日常用不到却占了背景分组的绝大部分高度，把「背景风格」「跟随全局」「不透明度」
 * 「模糊度」这些日常开关挤到上面。
 *
 * 显隐由**调试面板**（左上 logo 连点 5 次进入）→「实验功能」→「背景高级设置」控制，
 * 落点是 `debug.showBgAdvanced`（与 `debug.enableQishui` / `showRelaySetting` /
 * `showPlaybackIdentity` 同族，默认 `false`）。同一个布尔还控制「背景蒙版」那三个勾选框
 * （它同属「调功能」的量）；两块内容都在 `SettingPopup/index.tsx` 里按同一条件挂载。
 *
 * 为什么开关不放本弹窗里：那样等于把调试项的入口暴露给日常界面。放调试面板，
 * 正常用户永远看不到这两块，需要的人自己开。
 *
 * `debug.showBgAdvanced` 是原始布尔，`mergeSetting` 自动落盘；它不参与 `bgTune` 的
 * 渲染决策 —— 但它和 `bgTune.enabled` 都不切换渲染链：凡是传了这份参数的实例
 * （播放详情页 / 设置面板 / 歌单·专辑·歌手头部）一律用它渲染，`enabled` 只是面板上的开关。
 *
 * ⚠️ 数字输入框用**本地草稿 + 失焦提交**，不是逐键提交：
 * 逐键提交的话，想把 `16` 改成 `160`，输到 `1` 的瞬间就生效了，画面会先崩一下；
 * 清空输入框时还会产生 `NaN`。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, View } from 'react-native'
import Text from '@/components/common/Text'
import Input from '@/components/common/Input'
import CheckBox from '@/components/common/CheckBox'
import Button from '@/components/common/Button'
import Clipboard from '@react-native-clipboard/clipboard'
import { useBgTune, useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import { luminance, parseColor, toCssRgb } from '@/utils/color'
import useCoverPalette from '@/utils/hooks/useCoverPalette'
import { toast } from '@/utils/tools'
import {
  addStop,
  cloneOriginalTune,
  deriveTunePalette,
  formatBgTune,
  MAX_STOPS,
  MIN_STOPS,
  parseBgTune,
  removeStop,
  resolveTuneColor,
  applyCoverToStops,
  stopBaseColor,
  type BgTuneGradientKey,
  type BgTuneParams,
  type BgTuneStop,
} from '@/core/bgTune'
// ⚠️ 这两个是渲染器本体的实现（不是在面板里再写一份）：
// `buildTintStops` = 「封面主色」把字面色按封面色相重染的那个函数，
// `formatGradientStops` = 渲染侧的逐档格式，两边必须逐字一致才能对照。
import { buildTintStops, formatGradientStops } from '@/screens/PlayDetail/components/GradientBackground'
import styles from './style'

/** 各字段的合法区间，与 `core/bgTune.ts` 的 `normalizeBgTune` 保持一致 */
const RANGE = {
  blur: [0, 100],
  downsample: [1, 16],
  imageScale: [1, 3],
  imageOffsetY: [-400, 400],
  alpha: [0, 1],
  pos: [0, 1],
} as const

/* ============================================================================
 * [TUNE-PANEL-SYNC] —— 「⑤ 主渐变那几档颜色输入框为什么不跟着封面主色变」的诊断
 *
 * 现象（用户原话）：页面背景、弹窗背景都跟着封面主色变了（见渲染侧 `[GRADIENT-CHECK]`），
 * 可这个参数面板 ⑤ 主渐变里，每档前面的颜色输入框纹丝不动。
 *
 * 面板里显示的到底是什么：`playDetail.bgTune.gradient[i].color` —— **配置值本身**：
 *   - 填 token（`raw` / `auto` / `shield`）时，框里显示的就是这几个字母，
 *     派生色（封面主色算出来的 `#rrggbb`）只在 `GradientBackground` 渲染时才现算；
 *   - 填字面色（`#rrggbb`）时，框里显示的是当时写死的那串值。
 * 两条路都**没有任何代码把派生色回写进设置** —— 全仓写 `playDetail.bgTune` 的地方
 * 只有用户在本面板 / 界面调试里的手动编辑（`grep "updateSetting({ 'playDetail.bgTune"`）。
 *
 * 也就是说「封面主色」与「面板输入框」之间本来就没有数据通路，输入框不更新是必然的。
 *
 * ✅ 2026-09-18 晚用户拍板走**第一条路**：本文件现在会把渲染器算出的实际色
 * **回写**进 `playDetail.bgTune.gradient[i].color`（见下方「第一条路」那段 effect），
 * 原基准记在同档新增的 `src` 字段（`core/bgTune.ts`），避免明度逐首漂移。
 *
 * 这条日志逐首歌把这件事证出来，而不是继续用「理论上会更新」解释：
 *   ① 这首歌的封面主色是什么（含有没有取到、派生出 raw / auto / shield）；
 *   ② 面板拿到的数据是什么（⑤ 主渐变逐档 + ⑥ 内容护盾逐档）；
 *   ③ 与上一次相比面板数据到底有没有变；
 *   ④ 封面主色**算出来应该是哪几个色**（与渲染器同函数，不是我另算一套）；
 *   ⑤ 不更新的原因。
 * ========================================================================== */

/** 正在输入的**颜色**框数量 —— 输入中 `ColorField` 会拒绝外部值同步（`editingRef` 守卫） */
let editingColorFields = 0

/** 上一次打日志时的快照，用来回答「面板数据有没有变化」；跨挂载保留，重新打开面板也能看到差异 */
let lastPanelSnapshot: {
  coverColor: string | null
  pic: string
  gradient: string
} | null = null

/* ============================================================================
 * 未提交草稿的冲刷注册表 —— 只服务于「一键复制配置」
 *
 * `NumField` / `ColorField` 都是**失焦才提交**（`onBlur={commit}`），而 `onBlur` 是
 * **异步**事件（原生 blur 事件回传到 JS 才触发）。所以下面这条看似顺理成章的路走不通：
 *
 *     Keyboard.dismiss()  →  同步读 settingState.setting
 *
 * `Keyboard.dismiss()` 内部是 `TextInputState.blurTextInput(currentlyFocusedInput())`，
 * 它只**发起**失焦；`commit` 要等原生事件回来才跑，那一刻 `state.setting` 还是旧值 ——
 * 用户刚敲进去的数字会被漏掉，复制出来的是上一版配置。
 *
 * 于是改成：每个输入框把自己的 `commit` 注册进来，复制前**同步**全部冲刷一遍。
 * `commit → onCommit → patch → updateSetting` 整条链都是同步的
 * （`updateSetting` 里就是 `state.setting = newSetting`），
 * 冲刷完直接读 `state.setting` 即最新值 —— 不需要任何定时器，也没有竞态窗口。
 *
 * 用**模块级 Set** 而不是 React Context：这个面板同时只会挂载一份，
 * 而 Context 要么给 20 个输入框逐个多传一个 prop、要么把整棵 JSX 再包一层并重新缩进 ——
 * 两者都比「一个 Set + 输入框在 `useEffect` 里注册 / 卸载时自动注销」更啰嗦。
 * 注册项随卸载清理，不会跨挂载泄漏。
 * ========================================================================== */

const draftFlushers = new Set<() => void>()

/**
 * 把 `commit` 注册进冲刷表。
 *
 * 用 ref 包一层是为了让 `useEffect` 的依赖保持为空：`commit` 的依赖里有 `text`，
 * 每敲一个字都会变，直接进依赖会导致每敲一次就注销 + 重注册一次。
 */
const useFlushRegister = (commit: () => void) => {
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => {
    const flush = () => { commitRef.current() }
    draftFlushers.add(flush)
    return () => {
      draftFlushers.delete(flush)
    }
  }, [])
}

/**
 * 数值输入框：本地草稿 + 失焦提交。
 *
 * 不逐键提交的原因见文件头注释（中间态会崩画面 / 产生 NaN）。
 * 外部值变化时（点「填入默认模糊预设」、拖动调试界面等）会同步进来，
 * 但**正在输入时不同步**，否则会把用户正在敲的内容覆盖掉。
 */
const NumField = ({
  label,
  value,
  min,
  max,
  width = 58,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  width?: number
  onCommit: (next: number) => void
}) => {
  const theme = useTheme()
  const [text, setText] = useState(() => String(value))
  const editingRef = useRef(false)

  useEffect(() => {
    if (!editingRef.current) setText(String(value))
  }, [value])

  const commit = useCallback(() => {
    editingRef.current = false
    const parsed = Number.parseFloat(text)
    if (!Number.isFinite(parsed)) {
      // 空串 / 乱输 —— 直接回退到当前值，不要把 NaN 写进设置
      setText(String(value))
      return
    }
    const clamped = Math.min(max, Math.max(min, parsed))
    setText(String(clamped))
    if (clamped !== value) onCommit(clamped)
  }, [max, min, onCommit, text, value])

  // 点「复制配置」时会先被同步冲刷一次，保证刚敲进去、还没失焦的数字也进设置
  useFlushRegister(commit)

  return (
    <View style={[styles.field, { width }]}>
      <Text style={[styles.fieldLabel, { color: theme['c-font'] }]} numberOfLines={1}>
        {label}
      </Text>
      <Input
        value={text}
        size={12}
        /*
          ⚠️ 必须用 `numeric`，不能用 `numbers-and-punctuation`：
          后者在 Android 上只映射成 `TYPE_CLASS_NUMBER`（**不带 `TYPE_NUMBER_FLAG_DECIMAL`**），
          部分输入法会打不出小数点 —— 而不透明度全是 `0.0748` 这种小数、位移还会是负数。
          `numeric` = `TYPE_CLASS_NUMBER | FLAG_DECIMAL | FLAG_SIGNED`，正好覆盖「小数 + 负号」。
        */
        keyboardType="numeric"
        style={[styles.fieldInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
        onFocus={() => {
          editingRef.current = true
        }}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
      />
    </View>
  )
}

/** 颜色 token 输入框（`raw` / `auto` / `shield` / `#rrggbb`），左侧带一个色块预览 */
const ColorField = ({
  label,
  value,
  width = 86,
  onCommit,
}: {
  label: string
  value: string
  width?: number
  onCommit: (next: string) => void
}) => {
  const theme = useTheme()
  const [text, setText] = useState(() => value)
  const editingRef = useRef(false)

  useEffect(() => {
    if (!editingRef.current) setText(value)
  }, [value])

  const commit = useCallback(() => {
    // 只在「确实处于输入中」时回退计数：`copyTune` / `pasteTune` 会同步冲刷一遍草稿，
    // 不判一下就会把没在编辑的框也算成「编辑结束」，计数越刷越负。
    if (editingRef.current) {
      editingRef.current = false
      editingColorFields = Math.max(0, editingColorFields - 1)
    }
    const next = text.trim()
    if (!next) {
      setText(value)
      return
    }
    if (next !== value) onCommit(next)
  }, [onCommit, text, value])

  // 同 NumField：颜色 token 也是失焦才提交，复制前要能同步冲刷
  useFlushRegister(commit)

  // 只有字面色才能直接当色块；raw/auto/shield 是派生 token，用主题色占位
  const swatch = /^#|^rgb/i.test(value.trim()) ? value.trim() : theme['c-primary']

  return (
    <View style={[styles.field, { width }]}>
      <Text style={[styles.fieldLabel, { color: theme['c-font'] }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.colorRow}>
        <View style={[styles.swatch, { backgroundColor: swatch }]} />
        <Input
          value={text}
          size={12}
          autoCapitalize="none"
          style={[styles.fieldInput, styles.colorInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
          onFocus={() => {
            // 计数给 [TUNE-PANEL-SYNC] 用：正在输入的框即使封面主色变了也不会同步进来
            if (!editingRef.current) {
              editingRef.current = true
              editingColorFields += 1
            }
          }}
          onChangeText={setText}
          onBlur={commit}
          onSubmitEditing={commit}
        />
      </View>
    </View>
  )
}

/**
 * 参数面板。
 *
 * `pic` 由 `SettingPopup` 传入（= 弹窗背景实例用的同一张 `customBgPicPath || dynamicPic`），
 * **只**服务于 `[TUNE-PANEL-SYNC]` 诊断：它要拿封面主色判断「主渐变颜色输入框为什么不跟着变」。
 * 面板自己再调一次 `useBgPic()` 迟早会和弹窗实际用的那张分叉。
 */
export default ({ pic }: { pic?: string | null }) => {
  const t = useI18n()
  const theme = useTheme()
  const tune = useBgTune()
  const tuneDebug = useSettingValue('playDetail.bgTuneDebug')
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  const bgTint = useSettingValue('playDetail.bgTint')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const playMusicInfo = usePlayMusicInfo()
  /*
    `playMusicInfo.musicInfo` 的静态类型是 `LX.Music.MusicInfo | ListItem`，含**本地文件**那一支，
    而它没有 `name` / `singer`。日志只读名字，窄化到「在线」那一支即可 ——
    本地曲目取不到就打印「未知歌曲」，不影响这条日志要证明的事。
  */
  const musicInfo = playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
  const songName = musicInfo?.name || '(未知歌曲)'
  const singerName = musicInfo?.singer || ''

  /* ==========================================================================
   * [TUNE-PANEL-SYNC] —— 逐首歌回答「⑤ 主渐变那几档颜色输入框为什么不跟着封面主色变」
   * （来龙去脉见文件头；这里只负责把事实打出来，不做任何写回）
   * ======================================================================== */
  /*
    取色门必须与渲染侧**同一口径**（2026-10-30）：真值是布尔 `playDetail.bgTint`，不是
    `bgMaskStyle` —— 播放页的 effective maskStyle 被 `screens/PlayDetail/index.tsx` 的
    `maskStyleOverride` 改写成 tint，`bgMaskStyle` 在播放页没有可观测效果，照它判会两个方向都报反。

    三个轴一个都不能少：
    - `bgTint`    用户开关（`PageContent.tsx:121` 同样用它做前置）；
    - `bgStyle`   必须是「模糊渐变」档 —— 渲染侧的 `tintMaskEnabled` 还要求 `trueGaussian`
                  （`GradientBackground.tsx:998-999`），「全局模糊」档根本不进渐变链。
    - （`!endColor` 那一条本面板用不到：播放详情页实例不传 `endColor`。）

    ⚠️ 这一项**不影响下载/解码次数**：门 `tune.enabled || tintMaskEnabled`（`:347`）里
    `tune.enabled` 默认就是 true（`core/bgTune.ts` 的 `ORIGINAL_TUNE.enabled`），而渲染侧
    `tuneEnabled` 只看「有没有传 tune」不看 `enabled`，所以本开关怎么拨都不会新增一次取色。
  */
  const tintMaskEnabled = bgTint && bgStyle === 'trueGaussianGradient'
  const coverColor = useCoverPalette(tune.enabled || tintMaskEnabled ? pic : undefined)
  /*
    ⚠️ 浅色主题判定必须与 `GradientBackground` 同一口径（内容底色亮度 > 0.55）：
    浅 / 深两套派生系数完全不同，口径不一致算出的派生色会和渲染侧对不上。
  */
  const isLightTheme = luminance(parseColor(theme['c-content-background'])) > 0.55

  const palette = useMemo(() => deriveTunePalette(coverColor, isLightTheme), [coverColor, isLightTheme])
  /*
    「封面主色算出来应该是哪几个色」—— 走渲染器**同一函数**，不在这里另算一套：
    `tint` / `reference` 档渲染侧用 `buildTintStops`（连字面色也按封面色相重染），
    其余情况是 `resolveTuneColor`（只有 token 会跟着封面变）。拼出来就是实际渲染的主渐变。
  */
  const renderMain = useMemo(() => {
    const tinted = tune.enabled && tintMaskEnabled
      ? buildTintStops(coverColor, isLightTheme, tune.gradient.map((stop) => [stopBaseColor(stop), stop.alpha] as const))
      : null
    return tinted
      ? tinted.map(([color]) => color)
      : tune.gradient.map((stop) => resolveTuneColor(stopBaseColor(stop), palette, 'transparent'))
  }, [coverColor, isLightTheme, palette, tintMaskEnabled, tune.enabled, tune.gradient])

  useEffect(() => {
    /** 面板拿到的数据（= `playDetail.bgTune` 里 ⑤ 主渐变这一层的逐档原文） */
    const gradientText = formatGradientStops(tune.gradient)
    /** 派生色用渲染侧同一格式打印：`1档(0~0.25) raw→#0da5cc@0.32` */
    const derivedText = (stops: BgTuneStop[], rendered: string[]) =>
      formatGradientStops(
        stops.map((stop, index) => ({
          pos: stop.pos,
          color: stop.color,
          alpha: stop.alpha,
          resolved: rendered[index] ?? null,
        }))
      )

    const coverText = coverColor ?? null
    const prev = lastPanelSnapshot
    lastPanelSnapshot = { coverColor: coverText, pic: pic ?? '', gradient: gradientText }
    const coverChanged = prev != null && prev.coverColor !== coverText
    const gradientChanged = prev != null && prev.gradient !== gradientText

    const tokenStops: string[] = []
    const literalStops: string[] = []
    tune.gradient.forEach((stop, index) => {
      const token = stop.color.trim()
      if (/^(raw|auto|shield|bg)$/i.test(token)) tokenStops.push(`#${index + 1}=${token}`)
      else if (/^(#|rgb)/i.test(token)) literalStops.push(`#${index + 1}=${token}`)
    })

    const reasons: string[] = []
    if (tokenStops.length) {
      reasons.push(`⑤ 主渐变 ${tokenStops.join('、')} 填的是 token，输入框里显示的就是这几个字母本身；封面主色怎么变，这个字符串都不会变`)
    }
    if (literalStops.length) {
      reasons.push(`⑤ 主渐变 ${literalStops.join('、')} 填的是写死的字面色，只有用户手改才会变，封面主色不会改写它`)
    }
    if (tokenStops.length || literalStops.length) {
      reasons.push(
        tune.enabled && coverColor
          ? '已启用回写（第一条路）：渲染器算出的实际色会写回 playDetail.bgTune.gradient[i].color，原基准记在 src 字段，因此不会逐首漂移'
          : '未回写：回写要求「参数调试」开启且封面主色已取到 —— 取不到时写进去的是 fallback 透明色，会把配置写坏'
      )
    }
    if (prev == null) {
      reasons.push('这是本次挂载后的第一条上报（面板刚打开），没有上一次快照可比')
    } else if (gradientChanged) {
      reasons.push(`面板数据确实变了：${prev.gradient} → ${gradientText}；这一次输入框会跟着更新，说明同步链路本身是通的`)
    } else if (coverChanged) {
      reasons.push(`封面主色 ${prev.coverColor ?? 'none'} → ${coverText ?? 'none'} 变了，而面板数据（playDetail.bgTune.gradient）逐档完全没变 → 要么回写还没轮到（本轮渲染末尾才会写），要么这一档本来就不跟随封面（字面色只有在「封面主色 / 参考蒙版」模式下才会被重染）`)
    } else {
      reasons.push(`封面主色与面板数据都没变（封面主色仍是 ${coverText ?? 'none'}）→ 输入框不动是正确行为`)
    }
    if (!tune.enabled) reasons.push('「开启参数调试」开关是关的 —— 它现在只是面板上的开关，不再切换渲染链：播放详情页一律用 playDetail.bgTune（见 GradientBackground 的 tuneEnabled）')
    if (!coverColor) reasons.push('封面主色没取到（null）→ 派生色回落 fallback（透明）；这不是「输入框不更新」，是取色没回来，看 [COVER-ANALYSIS]')
    if (editingColorFields > 0) reasons.push(`当前有 ${editingColorFields} 个颜色框正在输入 → ColorField 的编辑守卫会拒绝外部值同步，框里是你正在敲的内容`)

    console.log([
      `[TUNE-PANEL-SYNC] song=${songName} singer=${singerName} tune=${tune.enabled ? 'on' : 'off'} bgTint=${bgTint} bgStyle=${bgStyle} bgMaskStyle=${bgMaskStyle} tintMaskEnabled=${tintMaskEnabled} theme=${isLightTheme ? 'light' : 'dark'}`,
      `  coverColor（这首歌的封面主色）=${coverText ?? 'null（未取到）'}`,
      `  coverPalette（由封面主色派生）raw=${palette.raw ? toCssRgb(palette.raw) : 'null'} canvas(auto)=${palette.canvas ? toCssRgb(palette.canvas) : 'null'} shield=${palette.shield ? toCssRgb(palette.shield) : 'null'}`,
      `  pic（面板与弹窗同源）=${pic ?? '(无)'}`,
      `  panelData（面板拿到的数据·⑤主渐变）=${gradientText}`,
      `  panelInputs（这几档颜色框此刻显示的值）=${tune.gradient.map((stop, index) => `#${index + 1} ${stop.color}`).join(' | ')}`,
      `  coverDerived（封面主色算出来应该是的色·⑤）=${derivedText(tune.gradient, renderMain)}`,
      `  panelChanged（与上一次上报相比）=gradient:${prev == null ? 'no-baseline' : gradientChanged ? 'changed' : 'unchanged'} coverColor:${prev == null ? 'no-baseline' : coverChanged ? 'changed' : 'unchanged'}`,
      `  reason=${reasons.join('；')}`,
    ].join('\n'))
  }, [bgMaskStyle, bgStyle, bgTint, coverColor, isLightTheme, palette, pic, renderMain, singerName, songName, tintMaskEnabled, tune.enabled, tune.gradient])

  /** 改一个顶层字段 */
  const patch = useCallback(
    (changes: Partial<BgTuneParams>) => {
      updateSetting({ 'playDetail.bgTune': { ...tune, ...changes } })
    },
    [tune]
  )

  /** 改某一层里第 index 档的某个字段 */
  const patchStop = useCallback(
    (key: BgTuneGradientKey, index: number, changes: Partial<BgTuneStop>) => {
      patch({
        [key]: tune[key].map((stop, i) => (i === index ? { ...stop, ...changes } : stop)),
      } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  /**
   * 手改某一档的颜色。
   *
   * ⚠️ 必须同时清掉 `src`（来源基准）：渲染 / 派生都从 `src ?? color` 出发，
   * 留着旧基准的话用户改完颜色画面**不会变**，看起来像「改了没反应」。
   * 清掉之后，下一次回写会拿用户这次填的值当新基准重新起算。
   */
  const patchStopColor = useCallback(
    (key: BgTuneGradientKey, index: number, color: string) => {
      patch({
        [key]: tune[key].map((stop, i) => (i === index ? { ...stop, color, src: undefined } : stop)),
      } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  /* ==========================================================================
   * 「第一条路」：把渲染器算出来的实际色**回写**进 `playDetail.bgTune.gradient[i].color`
   *
   * 用户选的路线：配置里就存实际色，调试面板的颜色输入框因此跟着封面主色走。
   * 代价是配置变成「每首歌一份」，用户手改过的值会被下一次切歌覆盖 —— 已明确接受。
   *
   * 三条守卫，缺一条就会出事：
   * - 取色没回来不写：此时 `resolveTuneColor` 回落透明，写进去等于把 token 永久换成 transparent；
   * - 有正在输入的颜色框不写：用户正在敲的那几个字符不能被抢；
   * - `applyCoverToStops` 值没变就返回原引用，这里据此跳过 —— 否则「写完触发重渲染 → 再算 → 再写」死循环。
   *
   * 明度不漂移靠 `BgTuneStop.src`：派生永远从「来源基准」出发，`color` 只是上一次的实际色。
   * ======================================================================== */
  useEffect(() => {
    if (!tune.enabled) return
    if (!coverColor) return
    // 模块级变量不是响应式的，读到的只是本次渲染那一刻的快照；够用了 ——
    // 正在输入时顶多这一轮不写，下一次封面主色变化会补上。
    if (editingColorFields > 0) return
    const next = applyCoverToStops(tune.gradient, renderMain)
    if (next === tune.gradient) return
    console.log(
      `[TUNE-PANEL-SYNC] 回写：封面主色 ${coverColor} → 主渐变 ${tune.gradient.map((s) => s.color).join(' | ')} ⇒ ${next.map((s) => s.color).join(' | ')}（来源基准 ${next.map((s) => s.src ?? s.color).join(' | ')}）`
    )
    patch({ gradient: next })
  }, [coverColor, patch, renderMain, tune.enabled, tune.gradient])

  /** 整层替换档位数组（增删档用） */
  const patchStops = useCallback(
    (key: BgTuneGradientKey, next: BgTuneStop[]) => {
      // addStop / removeStop 做不到时会返回**同一个数组引用**，判掉可以少写一次整份设置
      if (next === tune[key]) return
      patch({ [key]: next } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  const fillDefaultBlurPreset = useCallback(() => {
    // 「填入默认模糊预设」的起点必须和实际模糊界面完全一致：只替换参数，不改变总开关。
    // 这样用户在默认模糊界面上调节，开启调试后不会先遇到另一套画面。
    updateSetting({ 'playDetail.bgTune': { ...cloneOriginalTune(), enabled: tune.enabled } })
  }, [tune.enabled])

  const clearAlphas = useCallback(() => {
    // 「清空」= 7 层不透明度归零，颜色与位置保留 —— 给一个干净底子自己往上加
    patch({
      baseAlpha: 0,
      textureAlpha: 0,
      tintAlpha: 0,
      ambientAlpha: 0,
      noiseAlpha: 0,
      gradient: tune.gradient.map((s) => ({ ...s, alpha: 0 })),
    })
  }, [patch, tune.gradient])

  /**
   * 一键复制当前配置 —— 把整份 `playDetail.bgTune` 导出成格式化 JSON 放进剪贴板，
   * 用户直接粘到聊天里发给开发者，不用再截图 / 手抄 30 多个数值。
   *
   * `Clipboard.setString` 是**同步** API（返回 `void`），所以这里用同步 try/catch，
   * 不要照抄 `Log.tsx` 的 `await`（对 `void` 加 `await` 抓不到任何东西）。
   */
  const copyTune = useCallback(() => {
    // 先收起键盘（顺手也让输入框失焦）
    Keyboard.dismiss()
    /*
      关键一步：把每个输入框里「还没失焦的草稿」**同步**提交掉。
      不做这一步的话，用户敲完数字直接点复制，`state.setting` 里还是旧值 ——
      复制出来的是上一版配置，正好把这个功能的意义抵消掉。
    */
    draftFlushers.forEach((flush) => { flush() })
    try {
      /*
        从 store **同步**读，而不是用闭包里的 `tune`：
        上面刚冲刷完，闭包捕获的仍是冲刷前的旧值（`useSettingValue` 要等下一次渲染才更新）。
        `updateSetting` 内部就是 `state.setting = newSetting`，所以这里是同步可见的。
      */
      Clipboard.setString(formatBgTune(settingState.setting['playDetail.bgTune']))
      toast(t('play_detail_bg_tune_copy_success'))
    } catch {
      toast(t('play_detail_bg_tune_copy_failed'))
    }
  }, [t])

  /**
   * 从剪贴板导入配置。
   *
   * 导入前先同步冲刷输入框草稿，避免异步读取剪贴板期间旧的 onBlur 回调把新配置覆盖掉。
   * `enabled` 保留当前开关状态：粘贴参数不会意外关闭参数调试；界面调试开关本来就是独立设置。
   */
  const pasteTune = useCallback(async () => {
    Keyboard.dismiss()
    draftFlushers.forEach((flush) => { flush() })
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
   * 渲染一层渐变的全部档位。
   *
   * 每行末尾两个小按钮：
   * - `+` 在该档**与下一档之间**插一档（把那个区间拆成两段）。只出现在「后面还有区间」的档上 ——
   *   每个区间恰好对应一个 `+`；最后一档后面没有区间，给它 `+` 会被误解成「加在末尾」。
   * - `×` 删掉该档（相邻两个区间合并）。档数到 `MIN_STOPS` 下限时整个按钮不渲染。
   */
  const renderStops = (key: BgTuneGradientKey) => {
    const list = tune[key]
    const canAdd = list.length < MAX_STOPS
    const canRemove = list.length > MIN_STOPS
    return (
      <>
        {list.map((stop, index) => (
          <View key={`${key}-${index}`} style={styles.stopRow}>
            <Text style={[styles.stopIndex, { color: theme['c-font'] }]}>{`#${index}`}</Text>
            <ColorField
              label={t('play_detail_setting_bg_tune_color')}
              value={stop.color}
              onCommit={(next) => patchStopColor(key, index, next)}
            />
            <NumField
              label={t('play_detail_setting_bg_tune_alpha')}
              value={stop.alpha}
              min={RANGE.alpha[0]}
              max={RANGE.alpha[1]}
              onCommit={(next) => patchStop(key, index, { alpha: next })}
            />
            <NumField
              label={t('play_detail_setting_bg_tune_pos')}
              value={stop.pos}
              min={RANGE.pos[0]}
              max={RANGE.pos[1]}
              onCommit={(next) => patchStop(key, index, { pos: next })}
            />
            {canAdd && index < list.length - 1 ? (
              <Button onPress={() => patchStops(key, addStop(list, index))}>
                <View style={[styles.rowBtn, { borderColor: theme['c-primary'] }]}>
                  <Text style={[styles.rowBtnText, { color: theme['c-primary'] }]}>+</Text>
                </View>
              </Button>
            ) : null}
            {canRemove ? (
              <Button onPress={() => patchStops(key, removeStop(list, index))}>
                <View style={[styles.rowBtn, { borderColor: theme['c-primary'] }]}>
                  <Text style={[styles.rowBtnText, { color: theme['c-primary'] }]}>×</Text>
                </View>
              </Button>
            ) : null}
          </View>
        ))}
      </>
    )
  }

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_bg_tune')}</Text>
      <Text style={[styles.desc, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_desc')}
      </Text>

      <View style={styles.content}>
        <CheckBox
          marginBottom={3}
          marginRight={12}
          check={tune.enabled}
          label={t('play_detail_setting_bg_tune_enable')}
          onChange={(next) => patch({ enabled: next })}
        />
        <CheckBox
          marginBottom={3}
          check={tuneDebug}
          label={t('play_detail_setting_bg_tune_debug')}
          onChange={(next) => updateSetting({ 'playDetail.bgTuneDebug': next })}
        />
      </View>

      <View style={styles.btnRow}>
        <Button onPress={fillDefaultBlurPreset}>
          <View style={[styles.btn, { borderColor: theme['c-primary'] }]}>
            <Text style={[styles.btnText, { color: theme['c-primary'] }]}>
              {t('play_detail_setting_bg_tune_fill_reference')}
            </Text>
          </View>
        </Button>
        <Button onPress={clearAlphas}>
          <View style={[styles.btn, { borderColor: theme['c-primary'] }]}>
            <Text style={[styles.btnText, { color: theme['c-primary'] }]}>
              {t('play_detail_setting_bg_tune_clear')}
            </Text>
          </View>
        </Button>
        {/* 一键把整份参数导出成 JSON，方便贴给别人复现 */}
        <Button onPress={copyTune}>
          <View style={[styles.btn, { borderColor: theme['c-primary'] }]}>
            <Text style={[styles.btnText, { color: theme['c-primary'] }]}>
              {t('play_detail_bg_tune_copy')}
            </Text>
          </View>
        </Button>
        <Button onPress={pasteTune}>
          <View style={[styles.btn, { borderColor: theme['c-primary'] }]}>
            <Text style={[styles.btnText, { color: theme['c-primary'] }]}>
              {t('play_detail_bg_tune_paste')}
            </Text>
          </View>
        </Button>
      </View>

      {/* ---------- 模糊与几何（② 层的模糊参数 + 封面几何） ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_section_blur')}
      </Text>
      <View style={styles.stopRow}>
        <NumField
          label={t('play_detail_setting_bg_tune_blur_radius')}
          value={tune.blur}
          min={RANGE.blur[0]}
          max={RANGE.blur[1]}
          width={72}
          onCommit={(next) => patch({ blur: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_downsample')}
          value={tune.downsample}
          min={RANGE.downsample[0]}
          max={RANGE.downsample[1]}
          width={72}
          onCommit={(next) => patch({ downsample: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_image_scale')}
          value={tune.imageScale}
          min={RANGE.imageScale[0]}
          max={RANGE.imageScale[1]}
          width={72}
          onCommit={(next) => patch({ imageScale: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_image_offset')}
          value={tune.imageOffsetY}
          min={RANGE.imageOffsetY[0]}
          max={RANGE.imageOffsetY[1]}
          width={72}
          onCommit={(next) => patch({ imageOffsetY: next })}
        />
      </View>

      {/* ---------- ① 底色 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_layer1')}
      </Text>
      <View style={styles.stopRow}>
        <ColorField
          label={t('play_detail_setting_bg_tune_color')}
          value={tune.baseColor}
          onCommit={(next) => patch({ baseColor: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_alpha')}
          value={tune.baseAlpha}
          min={RANGE.alpha[0]}
          max={RANGE.alpha[1]}
          onCommit={(next) => patch({ baseAlpha: next })}
        />
      </View>

      {/* ---------- ② 模糊封面组 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_layer2')}
      </Text>
      <View style={styles.stopRow}>
        <NumField
          label={t('play_detail_setting_bg_tune_alpha')}
          value={tune.textureAlpha}
          min={RANGE.alpha[0]}
          max={RANGE.alpha[1]}
          onCommit={(next) => patch({ textureAlpha: next })}
        />
      </View>

      {/* ---------- ③ 染色 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_layer3')}
      </Text>
      <View style={styles.stopRow}>
        <ColorField
          label={t('play_detail_setting_bg_tune_color')}
          value={tune.tintColor}
          onCommit={(next) => patch({ tintColor: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_alpha')}
          value={tune.tintAlpha}
          min={RANGE.alpha[0]}
          max={RANGE.alpha[1]}
          onCommit={(next) => patch({ tintAlpha: next })}
        />
      </View>

      {/* ---------- ④ 环境色 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_layer4')}
      </Text>
      <View style={styles.stopRow}>
        <ColorField
          label={t('play_detail_setting_bg_tune_color')}
          value={tune.ambientColor}
          onCommit={(next) => patch({ ambientColor: next })}
        />
        <NumField
          label={t('play_detail_setting_bg_tune_alpha')}
          value={tune.ambientAlpha}
          min={RANGE.alpha[0]}
          max={RANGE.alpha[1]}
          onCommit={(next) => patch({ ambientAlpha: next })}
        />
      </View>

      {/* ---------- ⑤ 主渐变 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {`${t('play_detail_setting_bg_tune_layer5')} · ${t('play_detail_bg_tune_count', { num: tune.gradient.length, zone: tune.gradient.length - 1 })}`}
      </Text>
      {renderStops('gradient')}

      {/* ---------- ⑦ 噪点 ---------- */}
      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_layer7')}
      </Text>
      <View style={styles.stopRow}>
        <NumField
          label={t('play_detail_setting_bg_tune_alpha')}
          value={tune.noiseAlpha}
          min={RANGE.alpha[0]}
          max={RANGE.alpha[1]}
          onCommit={(next) => patch({ noiseAlpha: next })}
        />
      </View>

      <Text style={[styles.hint, { color: theme['c-font'] }]}>
        {t('play_detail_setting_bg_tune_color_hint')}
      </Text>
    </View>
  )
}
