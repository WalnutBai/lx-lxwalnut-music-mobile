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
import {
  buildTintStops,
  formatGradientStops,
} from '@/screens/PlayDetail/components/GradientBackground'
import styles from './style'

const RANGE = {
  blur: [0, 100],
  downsample: [1, 16],
  imageScale: [1, 3],
  imageOffsetY: [-400, 400],
  alpha: [0, 1],
  pos: [0, 1],
} as const

let editingColorFields = 0

let lastPanelSnapshot: {
  coverColor: string | null
  pic: string
  gradient: string
} | null = null

const draftFlushers = new Set<() => void>()

const useFlushRegister = (commit: () => void) => {
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => {
    const flush = () => {
      commitRef.current()
    }
    draftFlushers.add(flush)
    return () => {
      draftFlushers.delete(flush)
    }
  }, [])
}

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
      setText(String(value))
      return
    }
    const clamped = Math.min(max, Math.max(min, parsed))
    setText(String(clamped))
    if (clamped !== value) onCommit(clamped)
  }, [max, min, onCommit, text, value])

  useFlushRegister(commit)

  return (
    <View style={[styles.field, { width }]}>
      <Text style={[styles.fieldLabel, { color: theme['c-font'] }]} numberOfLines={1}>
        {label}
      </Text>
      <Input
        value={text}
        size={12}
        keyboardType="numeric"
        style={[
          styles.fieldInput,
          { borderColor: theme['c-border-background'], color: theme['c-font'] },
        ]}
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

  useFlushRegister(commit)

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
          style={[
            styles.fieldInput,
            styles.colorInput,
            { borderColor: theme['c-border-background'], color: theme['c-font'] },
          ]}
          onFocus={() => {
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

export default ({ pic }: { pic?: string | null }) => {
  const t = useI18n()
  const theme = useTheme()
  const tune = useBgTune()
  const tuneDebug = useSettingValue('playDetail.bgTuneDebug')
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const playMusicInfo = usePlayMusicInfo()
  const musicInfo = playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
  const songName = musicInfo?.name || '(未知歌曲)'
  const singerName = musicInfo?.singer || ''

  const tintMaskEnabled = true
  const coverColor = useCoverPalette(tune.enabled || tintMaskEnabled ? pic : undefined)
  const isLightTheme = luminance(parseColor(theme['c-content-background'])) > 0.55

  const palette = useMemo(
    () => deriveTunePalette(coverColor, isLightTheme),
    [coverColor, isLightTheme]
  )
  const renderMain = useMemo(() => {
    const tinted =
      tune.enabled && tintMaskEnabled
        ? buildTintStops(
            coverColor,
            isLightTheme,
            tune.gradient.map((stop) => [stopBaseColor(stop), stop.alpha] as const)
          )
        : null
    return tinted
      ? tinted.map(([color]) => color)
      : tune.gradient.map((stop) => resolveTuneColor(stopBaseColor(stop), palette, 'transparent'))
  }, [coverColor, isLightTheme, palette, tintMaskEnabled, tune.enabled, tune.gradient])

  useEffect(() => {
    const gradientText = formatGradientStops(tune.gradient)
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
      reasons.push(
        `⑤ 主渐变 ${tokenStops.join('、')} 填的是 token，输入框里显示的就是这几个字母本身；封面主色怎么变，这个字符串都不会变`
      )
    }
    if (literalStops.length) {
      reasons.push(
        `⑤ 主渐变 ${literalStops.join('、')} 填的是写死的字面色，只有用户手改才会变，封面主色不会改写它`
      )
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
      reasons.push(
        `面板数据确实变了：${prev.gradient} → ${gradientText}；这一次输入框会跟着更新，说明同步链路本身是通的`
      )
    } else if (coverChanged) {
      reasons.push(
        `封面主色 ${prev.coverColor ?? 'none'} → ${coverText ?? 'none'} 变了，而面板数据（playDetail.bgTune.gradient）逐档完全没变 → 要么回写还没轮到（本轮渲染末尾才会写），要么这一档本来就不跟随封面（字面色只有在「封面主色 / 参考蒙版」模式下才会被重染）`
      )
    } else {
      reasons.push(
        `封面主色与面板数据都没变（封面主色仍是 ${coverText ?? 'none'}）→ 输入框不动是正确行为`
      )
    }
    if (!tune.enabled)
      reasons.push(
        '「开启参数调试」开关是关的 —— 它现在只是面板上的开关，不再切换渲染链：播放详情页一律用 playDetail.bgTune（见 GradientBackground 的 tuneEnabled）'
      )
    if (!coverColor)
      reasons.push(
        '封面主色没取到（null）→ 派生色回落 fallback（透明）；这不是「输入框不更新」，是取色没回来，看 [COVER-ANALYSIS]'
      )
    if (editingColorFields > 0)
      reasons.push(
        `当前有 ${editingColorFields} 个颜色框正在输入 → ColorField 的编辑守卫会拒绝外部值同步，框里是你正在敲的内容`
      )

    console.log(
      [
        `[TUNE-PANEL-SYNC] song=${songName} singer=${singerName} tune=${tune.enabled ? 'on' : 'off'} bgStyle=${bgStyle} bgMaskStyle=${bgMaskStyle} tintMaskEnabled=${tintMaskEnabled} theme=${isLightTheme ? 'light' : 'dark'}`,
        `  coverColor（这首歌的封面主色）=${coverText ?? 'null（未取到）'}`,
        `  coverPalette（由封面主色派生）raw=${palette.raw ? toCssRgb(palette.raw) : 'null'} canvas(auto)=${palette.canvas ? toCssRgb(palette.canvas) : 'null'} shield=${palette.shield ? toCssRgb(palette.shield) : 'null'}`,
        `  pic（面板与弹窗同源）=${pic ?? '(无)'}`,
        `  panelData（面板拿到的数据·⑤主渐变）=${gradientText}`,
        `  panelInputs（这几档颜色框此刻显示的值）=${tune.gradient.map((stop, index) => `#${index + 1} ${stop.color}`).join(' | ')}`,
        `  coverDerived（封面主色算出来应该是的色·⑤）=${derivedText(tune.gradient, renderMain)}`,
        `  panelChanged（与上一次上报相比）=gradient:${prev == null ? 'no-baseline' : gradientChanged ? 'changed' : 'unchanged'} coverColor:${prev == null ? 'no-baseline' : coverChanged ? 'changed' : 'unchanged'}`,
        `  reason=${reasons.join('；')}`,
      ].join('\n')
    )
  }, [
    bgMaskStyle,
    bgStyle,
    coverColor,
    isLightTheme,
    palette,
    pic,
    renderMain,
    singerName,
    songName,
    tintMaskEnabled,
    tune.enabled,
    tune.gradient,
  ])

  const patch = useCallback(
    (changes: Partial<BgTuneParams>) => {
      updateSetting({ 'playDetail.bgTune': { ...tune, ...changes } })
    },
    [tune]
  )

  const patchStop = useCallback(
    (key: BgTuneGradientKey, index: number, changes: Partial<BgTuneStop>) => {
      patch({
        [key]: tune[key].map((stop, i) => (i === index ? { ...stop, ...changes } : stop)),
      } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  const patchStopColor = useCallback(
    (key: BgTuneGradientKey, index: number, color: string) => {
      patch({
        [key]: tune[key].map((stop, i) =>
          i === index ? { ...stop, color, src: undefined } : stop
        ),
      } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  useEffect(() => {
    if (!tune.enabled) return
    if (!coverColor) return
    if (editingColorFields > 0) return
    const next = applyCoverToStops(tune.gradient, renderMain)
    if (next === tune.gradient) return
    console.log(
      `[TUNE-PANEL-SYNC] 回写：封面主色 ${coverColor} → 主渐变 ${tune.gradient.map((s) => s.color).join(' | ')} ⇒ ${next.map((s) => s.color).join(' | ')}（来源基准 ${next.map((s) => s.src ?? s.color).join(' | ')}）`
    )
    patch({ gradient: next })
  }, [coverColor, patch, renderMain, tune.enabled, tune.gradient])

  const patchStops = useCallback(
    (key: BgTuneGradientKey, next: BgTuneStop[]) => {
      if (next === tune[key]) return
      patch({ [key]: next } as Partial<BgTuneParams>)
    },
    [patch, tune]
  )

  const fillDefaultBlurPreset = useCallback(() => {
    updateSetting({ 'playDetail.bgTune': { ...cloneOriginalTune(), enabled: tune.enabled } })
  }, [tune.enabled])

  const clearAlphas = useCallback(() => {
    patch({
      baseAlpha: 0,
      textureAlpha: 0,
      tintAlpha: 0,
      ambientAlpha: 0,
      noiseAlpha: 0,
      gradient: tune.gradient.map((s) => ({ ...s, alpha: 0 })),
    })
  }, [patch, tune.gradient])

  const copyTune = useCallback(() => {
    Keyboard.dismiss()
    draftFlushers.forEach((flush) => {
      flush()
    })
    try {
      Clipboard.setString(formatBgTune(settingState.setting['playDetail.bgTune']))
      toast(t('play_detail_bg_tune_copy_success'))
    } catch {
      toast(t('play_detail_bg_tune_copy_failed'))
    }
  }, [t])

  const pasteTune = useCallback(async () => {
    Keyboard.dismiss()
    draftFlushers.forEach((flush) => {
      flush()
    })
    try {
      const imported = parseBgTune(await Clipboard.getString())
      const current = settingState.setting['playDetail.bgTune']
      updateSetting({ 'playDetail.bgTune': { ...imported, enabled: current.enabled } })
      toast(t('play_detail_bg_tune_paste_success'))
    } catch {
      toast(t('play_detail_bg_tune_paste_failed'))
    }
  }, [t])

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

      <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>
        {`${t('play_detail_setting_bg_tune_layer5')} · ${t('play_detail_bg_tune_count', { num: tune.gradient.length, zone: tune.gradient.length - 1 })}`}
      </Text>
      {renderStops('gradient')}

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
