import { memo, useCallback, useEffect, useState } from 'react'
import { View, Text as RNText, Switch, TouchableOpacity, TextInput } from 'react-native'

import Section from '../../components/Section'
import Slider from '@/components/common/Slider'
import { useI18n } from '@/lang/i18n'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import {
  isSupported,
  getNumberOfBands,
  getBandLevelRange,
  getCenterFreq,
  setBandLevel,
  getNumberOfPresets,
  usePreset,
  getPresetLevels,
  setEnabled,
  loadEqConfig,
  saveEqConfig,
  getPlayerSessionId,
  setSessionId,
  applySavedEq,
  loadCustomPresets,
  saveCustomPreset,
  deleteCustomPreset,
  CustomPreset,
} from '@/utils/equalizer'
import { onStateChange } from '@/plugins/player'
import { logInfo, logWarn, logError } from '@/utils/audioFxLog'

type Status = 'loading' | 'ready' | 'error' | 'unsupported'

// 模块级「UI 快照」：均衡器只初始化一次，此后折叠/展开重挂载时直接用快照同步恢复
// 全部界面状态，首帧即是 ready + 滑块停留在上次位置，绝不再闪「初始化中」、滑块从 0 跳起。
// 快照在每次配置变化（开关/滑块/预设/自定义预设增删）时随 storage 一起更新。
interface EqSnapshot {
  bands: number
  range: [number, number]
  centerFreqs: number[]
  presetCount: number
  presetList: { label: string; nativeIndex: number }[]
  levels: number[]
  enabled: boolean
  selectedPreset: number
  selectedCustomId: string | null
  customPresets: CustomPreset[]
}
let eqSnapshot: EqSnapshot | null = null

const formatFreq = (freq: number): string => {
  if (freq >= 1000) {
    const k = freq / 1000
    return `${Number.isInteger(k) ? k : k.toFixed(1)}kHz`
  }
  return `${freq}Hz`
}

const formatDb = (mb: number): string => `${(mb / 100).toFixed(1)} dB`

// 适配不同 ROM：getCenterFreq 有的返回 Hz，有的返回 mHz（Hz*1000）。
// Android 标准返回 mHz（毫赫兹），真实 EQ 中心频率不会高于 20kHz（=20000Hz）。
// 以 20000 为界：raw > 20000 视为 mHz 除以 1000（如 60000→60Hz、230000→230Hz），
// raw <= 20000 视为已是 Hz（如 60、14000），避免把 60Hz 误判成 60kHz。
const normalizeFreq = (raw: number): number => {
  return raw > 20000 ? raw / 1000 : raw
}

// 均衡器预设中文名：按 Android 标准 Equalizer 预设索引顺序映射，覆盖常见 10 种；
// 超出范围的用「预设N」兜底，保证界面全中文、不依赖厂商返回的英文/本地化名。
const PRESET_NAMES_CN = ['默认', '古典', '舞曲', '平直', '民谣', '重金属', '嘻哈', '爵士', '流行', '摇滚']
// 内置标准预设曲线锚点（millibel，5 个语义频段位置：极低/低/中/高/极高，与 PRESET_NAMES_CN 一一对应）。
// 仅作降级展示的「形状」；实际段数由设备 getNumberOfBands() 决定，点预设时按设备段数插值展开，
// 保证 5 段/10 段设备全部滑块都能动。播放时若原生 applied=true 会用真实读回曲线覆盖。
const PRESET_ANCHORS = [
  [0, 0, 0, 0, 0],          // 默认
  [100, 100, 0, 100, 100],   // 古典
  [300, 0, -100, 0, 0],      // 舞曲
  [0, 0, 0, 0, 0],           // 平直
  [100, 0, 0, 0, 100],       // 民谣
  [200, 0, -100, 0, 200],    // 重金属
  [300, 100, 0, 0, 0],       // 嘻哈
  [200, 0, 0, 0, 200],       // 爵士
  [0, 100, 200, 100, 0],     // 流行
  [200, 0, -100, 0, 200],    // 摇滚
]
// 把 5 锚点按设备实际频段数 bands 线性插值展开，结果 snap 到 100 的整数倍（与滑块 step 一致）
const resampleCurve = (anchor: number[], bands: number): number[] => {
  const out: number[] = []
  if (bands <= 0) return out
  if (bands <= anchor.length) return anchor.slice(0, bands)
  for (let i = 0; i < bands; i++) {
    const p = bands === 1 ? 0 : i / (bands - 1)
    const x = p * (anchor.length - 1)
    const k = Math.floor(x)
    const frac = x - k
    const a = anchor[k]
    const b = anchor[Math.min(k + 1, anchor.length - 1)]
    out.push(Math.round((a + (b - a) * frac) / 100) * 100)
  }
  return out
}
// 自定义预设在「保存设备段数」与「当前设备段数」不同时，按长度线性插值重采样
const resampleTo = (levels: number[], toBands: number): number[] => {
  if (toBands <= 0) return []
  if (levels.length === toBands) return [...levels]
  if (levels.length === 0) return new Array(toBands).fill(0)
  const out: number[] = []
  for (let i = 0; i < toBands; i++) {
    const p = toBands === 1 ? 0 : i / (toBands - 1)
    const x = p * (levels.length - 1)
    const k = Math.floor(x)
    const frac = x - k
    const a = levels[k]
    const b = levels[Math.min(k + 1, levels.length - 1)]
    out.push(Math.round((a + (b - a) * frac) / 100) * 100)
  }
  return out
}
const getPresetNameCn = (index: number): string => {
  if (index >= 0 && index < PRESET_NAMES_CN.length) return PRESET_NAMES_CN[index]
  return `预设${index + 1}`
}

export default memo(({ showTitle = true }: { showTitle?: boolean }) => {
  const t = useI18n()
  const theme = useTheme()

  const [status, setStatus] = useState<Status>('loading')
  const [enabled, setEnabledState] = useState(false)
  const [bands, setBands] = useState(0)
  const [range, setRange] = useState<[number, number]>([-1500, 1500])
  const [centerFreqs, setCenterFreqs] = useState<number[]>([])
  const [levels, setLevels] = useState<number[]>([])
  const [presets, setPresets] = useState<{ label: string; nativeIndex: number }[]>([])
  const [selectedPreset, setSelectedPreset] = useState(-1)
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>([])
  const [selectedCustomId, setSelectedCustomId] = useState<string | null>(null)
  const [showSaveInput, setShowSaveInput] = useState(false)
  const [newName, setNewName] = useState('')

  // 同步刷新 UI 快照：每次配置/选择变化后调用，保证「折叠→展开」恢复到最新界面状态。
  // 快照模块级持有，跨重挂载存活；值与本次渲染的最新 state 保持一致。
  const updateSnapshot = useCallback((patch: Partial<EqSnapshot>) => {
    if (!eqSnapshot) return
    eqSnapshot = { ...eqSnapshot, ...patch }
  }, [])

  // 把界面初始化为「可调节」状态：有播放器会话则绑定播放器（EQ 作用于音乐），
  // 否则原生自动用保活轨道（EQ 始终可创建，调音板永久显示可调）
  const init = useCallback(async () => {
    if (!isSupported()) {
      logWarn('[EQ] init 中止：NativeModules.EqualizerModule 不存在（不支持）')
      setStatus('unsupported')
      return
    }
    // ⚠️ 关键：已有快照则不再初始化。折叠/展开导致的重挂载直接同步恢复 UI，
    // 首帧即为 ready、滑块停在原位，不闪「初始化中」、不从 0 跳。
    // 播放会话绑定仍由 useEffect 里的 onStateChange(Playing/Paused) → applySavedEq() 负责。
    if (eqSnapshot) {
      logInfo('[EQ] 复用 UI 快照，直接恢复界面（不重新初始化）')
      setBands(eqSnapshot.bands)
      setRange(eqSnapshot.range)
      setCenterFreqs(eqSnapshot.centerFreqs)
      setPresets(eqSnapshot.presetList)
      setCustomPresets(eqSnapshot.customPresets)
      setLevels(eqSnapshot.levels)
      setEnabledState(eqSnapshot.enabled)
      setSelectedPreset(eqSnapshot.selectedPreset)
      setSelectedCustomId(eqSnapshot.selectedCustomId)
      setStatus('ready')
      return
    }
    setStatus('loading')
    try {
      logInfo('[EQ] init 开始：查询播放器音频会话')
      const sid = await getPlayerSessionId()
      logInfo('[EQ] getPlayerSessionId ->', sid)
      if (sid > 0) {
        logInfo('[EQ] 绑定均衡器到播放器会话', sid)
        setSessionId(sid)
      } else {
        logWarn('[EQ] 无播放会话，使用保活轨道（调音板永久可显示可调）')
      }

      const bandCount = await getNumberOfBands()
      logInfo('[EQ] getNumberOfBands ->', bandCount)
      if (bandCount <= 0) {
        logError('[EQ] 频段数为 0，抛出异常 no bands')
        throw new Error('no bands')
      }
      const [min, max] = await getBandLevelRange()
      logInfo('[EQ] getBandLevelRange ->', min, max)
      const rawFreqs: number[] = []
      const freqs: number[] = []
      for (let i = 0; i < bandCount; i++) {
        const raw = await getCenterFreq(i)
        rawFreqs.push(raw)
        freqs.push(normalizeFreq(raw))
      }
      logInfo('[EQ] centerFreqs raw ->', JSON.stringify(rawFreqs), 'normalized ->', JSON.stringify(freqs.map(formatFreq)))

      const presetCount = await getNumberOfPresets()
      const presetList: { label: string; nativeIndex: number }[] = []
      for (let i = 0; i < presetCount; i++) {
        const label = getPresetNameCn(i)
        // 隐藏「平直」预设：仅界面不展示，保留原生索引对齐（不动 PRESET_NAMES_CN / PRESET_ANCHORS），
        // 以免后面「民谣/重金属/嘻哈…」错映射到错误的系统预设
        if (label === '平直') continue
        presetList.push({ label, nativeIndex: i })
      }
      logInfo('[EQ] init 预设列表(中文) ->', presetCount, JSON.stringify(presetList.map(p => p.label)))

      const saved = await loadEqConfig()
      const cps = await loadCustomPresets()
      let initLevels: number[] = []
      let initEnabled = false
      let initPreset = -1
      let initCustomId: string | null = null
      if (saved) {
        initEnabled = saved.enabled
        initPreset = saved.preset
        initCustomId = saved.customId ?? null
        initLevels = (saved.levels ?? []).slice(0, bandCount)
        while (initLevels.length < bandCount) initLevels.push(0)
      } else {
        initLevels = new Array(bandCount).fill(0)
      }

      setBands(bandCount)
      setRange([min, max])
      setCenterFreqs(freqs)
      setLevels(initLevels)
      setPresets(presetList)
      setCustomPresets(cps)
      setEnabledState(initEnabled)
      setSelectedPreset(initPreset)
      setSelectedCustomId(initCustomId)
      setStatus('ready')
      // 首次初始化完成：写入快照，后续重挂载直接恢复，不再重复初始化
      eqSnapshot = {
        bands: bandCount,
        range: [min, max],
        centerFreqs: freqs,
        presetCount,
        presetList,
        levels: initLevels,
        enabled: initEnabled,
        selectedPreset: initPreset,
        selectedCustomId: initCustomId,
        customPresets: cps,
      }
      logInfo('[EQ] init 完成并写入 UI 快照，status=ready 自定义预设数=' + cps.length + ' 已选customId=' + (initCustomId ?? '无'))

      // 用本地 bandCount 直接下发，避免闭包中 bands 状态尚未更新
      if (saved) {
        logInfo('[EQ] init 应用已保存配置：enabled=' + saved.enabled + ' preset=' + saved.preset)
        setEnabled(saved.enabled)
        if (saved.preset >= 0) {
          usePreset(saved.preset)
          logInfo('[EQ] init 已应用已保存预设 preset=' + saved.preset)
        }
        const n = Math.min(saved.levels.length, bandCount)
        for (let i = 0; i < n; i++) setBandLevel(i, saved.levels[i])
      }
    } catch (e: any) {
      logError('[EQ] init 失败！code=', e?.code, 'message=', e?.message, 'err=', e)
      setStatus('error')
    }
  }, [])

  // 进入界面即初始化（调音板永久显示）；监听播放状态：播放/恢复时把 EQ 挂到播放器会话。
  // 注意：Stopped/None 时不再清零会话（setSessionId(0)）——否则会把 EQ 拽回保活占位轨道，
  // 导致播放中均衡器完全失效（与 AudioFx 已修复的同类 bug 对齐；
  // 播放器会话已在原生用 generateAudioSessionId() 固定，挂着的会话不会因暂停/停止失效）。
  useEffect(() => {
    void init()
    const unsub = onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        // 播放/恢复：把均衡器切到播放器会话并套用已保存配置
        void applySavedEq()
      }
    })
    return () => {
      unsub()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init])

  const handleToggle = useCallback((value: boolean) => {
    setEnabledState(value)
    setEnabled(value)
    void saveEqConfig({ enabled: value, preset: selectedPreset, levels, customId: selectedCustomId ?? undefined })
    updateSnapshot({ enabled: value })
  }, [selectedPreset, levels, selectedCustomId, updateSnapshot])

  const handleBandChange = useCallback((index: number, value: number) => {
    const rounded = Math.round(value / 100) * 100
    setLevels(prev => {
      const next = [...prev]
      next[index] = rounded
      void saveEqConfig({ enabled, preset: -1, levels: next })
      updateSnapshot({ levels: next, selectedPreset: -1, selectedCustomId: null })
      return next
    })
    setSelectedPreset(-1)
    setSelectedCustomId(null)
    setBandLevel(index, rounded)
  }, [enabled, updateSnapshot])

  const handlePreset = useCallback(async (index: number) => {
    logInfo('[EQ] 点击预设 index=' + index + ' 开关enabled=' + enabled)
    // 先用内置标准曲线兜底（保活会话未播放时也能立刻切换可见），原生成功再覆盖
    const fallback = resampleCurve(PRESET_ANCHORS[index] ?? [], bands)
    const next: number[] = new Array(bands).fill(0).map((_, i) => fallback[i] ?? 0)
    try {
      const res = await getPresetLevels(index)
      logInfo('[EQ] 预设' + index + ' 原生applied=' + res.applied + ' 读回曲线=' + JSON.stringify(res.levels))
      if (res.applied && res.levels.length === bands) {
        // 原生真实生效：用真实读回曲线
        for (let i = 0; i < bands; i++) next[i] = res.levels[i]
      } else {
        logWarn('[EQ] 原生 usePreset 在保活/未播放会话上不适用，已改用内置标准预设曲线下发 index=' + index)
      }
    } catch (e: any) {
      logWarn('[EQ] 未调节原因：getPresetLevels 抛错 code=' + (e?.code) + ' msg=' + (e?.message), e)
    }
    // 关键修复：无论原生 usePreset 是否成功，都把最终曲线下发到原生 Equalizer，
    // 让点击预设即时生效（不必等下次播放/暂停触发 applySavedEq）。
    // 仅在已绑定有效会话时有效；session=0（未播放且无保活会话）时原生会抛错，这里静默忽略。
    try {
      for (let i = 0; i < bands; i++) setBandLevel(i, next[i] ?? 0)
      logInfo('[EQ] 已把预设曲线下发到原生 Equalizer（' + bands + ' 段），点击预设即时生效')
    } catch (e: any) {
      logWarn('[EQ] 预设曲线下发原生失败（当前可能无有效音频会话）:', e?.message)
    }
    // 判断是否真的发生了调节：与当前滑块值对比
    const changed = next.some((v, i) => v !== (levels[i] ?? 0))
    logInfo('[EQ] 自动调节判定=' + changed + ' 原因=' + (changed ? '曲线与当前不同，已刷新滑块' : '曲线与当前一致，无需变动'))
    setLevels(next)
    setSelectedPreset(index)
    setSelectedCustomId(null)
    void saveEqConfig({ enabled, preset: index, levels: next })
    updateSnapshot({ levels: next, selectedPreset: index, selectedCustomId: null })
  }, [enabled, levels, bands, updateSnapshot])

  // 应用命名自定义预设：用其保存的曲线（按当前设备段数重采样）下发，并标记选中
  const handleCustomPreset = useCallback(async (cp: CustomPreset) => {
    const next = resampleTo(cp.levels, bands)
    for (let i = 0; i < bands; i++) setBandLevel(i, next[i] ?? 0)
    setLevels(next)
    setSelectedCustomId(cp.id)
    setSelectedPreset(-1)
    void saveEqConfig({ enabled, preset: -1, levels: next, customId: cp.id })
    logInfo('[EQ] 应用自定义预设 name=' + cp.name + ' id=' + cp.id)
    updateSnapshot({ levels: next, selectedCustomId: cp.id, selectedPreset: -1 })
  }, [bands, enabled, updateSnapshot])

  // 把当前滑块曲线保存为命名自定义预设
  const handleSaveCustom = useCallback(async () => {
    const name = newName.trim()
    if (!name) return
    const cp = await saveCustomPreset(name, levels, bands)
    setCustomPresets(prev => {
      const next = [...prev, cp]
      updateSnapshot({ customPresets: next })
      return next
    })
    setSelectedCustomId(cp.id)
    setSelectedPreset(-1)
    setShowSaveInput(false)
    setNewName('')
    void saveEqConfig({ enabled, preset: -1, levels, customId: cp.id })
    logInfo('[EQ] 已保存并选中自定义预设 name=' + name)
    updateSnapshot({ selectedCustomId: cp.id, selectedPreset: -1 })
  }, [newName, levels, bands, enabled, updateSnapshot])

  const handleDeleteCustom = useCallback(async (id: string) => {
    await deleteCustomPreset(id)
    setCustomPresets(prev => {
      const next = prev.filter(c => c.id !== id)
      updateSnapshot({ customPresets: next })
      return next
    })
    if (selectedCustomId === id) {
      setSelectedCustomId(null)
      void saveEqConfig({ enabled, preset: -1, levels })
      updateSnapshot({ selectedCustomId: null })
    }
    logInfo('[EQ] 已从列表移除自定义预设 id=' + id)
  }, [selectedCustomId, enabled, levels, updateSnapshot])

  const styles = createStyle({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 8,
    },
    label: {
      fontSize: 14,
      color: theme['c-font'],
    },
    hint: {
      fontSize: 13,
      color: theme['c-font-label'],
      paddingVertical: 16,
      textAlign: 'center',
    },
    bandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
    },
    freqText: {
      width: 54,
      fontSize: 12,
      color: theme['c-font-label'],
    },
    dbText: {
      width: 58,
      fontSize: 12,
      color: theme['c-font-label'],
      textAlign: 'right',
    },
    presetWrap: {
      marginTop: 4,
    },
    presetLabel: {
      fontSize: 13,
      color: theme['c-font'],
      marginBottom: 8,
    },
    presetGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
    },
    presetCell: {
      width: '23%',
      paddingVertical: 9,
      borderRadius: 8,
      marginBottom: 10,
      backgroundColor: theme['c-primary-alpha-800'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipActive: {
      backgroundColor: theme['c-primary'],
    },
    chipText: {
      fontSize: 12,
      color: theme['c-primary-font'],
    },
    chipTextActive: {
      color: '#fff',
    },
    customWrap: {
      marginTop: 12,
    },
    customHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    addCell: {
      width: '23%',
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: theme['c-primary'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    addCellText: {
      fontSize: 12,
      color: '#fff',
    },
    saveBox: {
      marginBottom: 10,
    },
    input: {
      width: '100%',
      height: 38,
      borderWidth: 1,
      borderColor: theme['c-border'],
      borderRadius: 8,
      paddingHorizontal: 8,
      color: theme['c-font'],
      fontSize: 13,
      marginBottom: 8,
    },
    saveActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
    },
    saveOk: {
      width: '23%',
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: theme['c-primary'],
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: '2%',
    },
    saveCancel: {
      width: '23%',
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: theme['c-primary-alpha-500'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    customCell: {
      width: '23%',
      paddingVertical: 9,
      borderRadius: 8,
      marginBottom: 10,
      backgroundColor: theme['c-primary-alpha-800'],
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    customCellActive: {
      backgroundColor: theme['c-primary'],
    },
    customNameText: {
      fontSize: 12,
      color: theme['c-primary-font'],
      textAlign: 'center',
    },
    customDel: {
      position: 'absolute',
      top: 1,
      right: 1,
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      backgroundColor: 'rgba(0,0,0,0.35)',
    },
    customDelText: {
      color: '#fff',
      fontSize: 12,
      lineHeight: 14,
    },
    retryBtn: {
      marginTop: 8,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingVertical: 6,
      borderRadius: 14,
      backgroundColor: theme['c-primary'],
    },
    retryText: {
      color: '#fff',
      fontSize: 13,
    },
  })

  return (
    <Section title={t('setting_equalizer')} sectionId="setting_equalizer" showTitle={showTitle}>
      <View>
        {status === 'unsupported' && (
          <RNText style={styles.hint}>{t('setting_equalizer_not_supported')}</RNText>
        )}

        {status === 'error' && (
          <View>
            <RNText style={styles.hint}>{t('setting_equalizer_play_hint')}</RNText>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void init()}>
              <RNText style={styles.retryText}>{t('setting_equalizer_retry')}</RNText>
            </TouchableOpacity>
          </View>
        )}

        {status === 'loading' && (
          <RNText style={styles.hint}>{t('setting_equalizer_loading')}</RNText>
        )}

        {status === 'ready' && (
          <View>
            <View style={styles.row}>
              <RNText style={styles.label}>{t('setting_equalizer_enable')}</RNText>
              <Switch
                value={enabled}
                onValueChange={handleToggle}
                thumbColor={enabled ? '#fff' : '#f4f3f4'}
              />
            </View>

            <View style={styles.presetWrap}>
              <RNText style={styles.presetLabel}>{t('setting_equalizer_preset')}</RNText>
              <View style={styles.presetGrid}>
                {presets.map((p) => (
                  <TouchableOpacity
                    key={p.nativeIndex}
                    style={[styles.presetCell, selectedPreset === p.nativeIndex && styles.chipActive]}
                    onPress={() => void handlePreset(p.nativeIndex)}
                  >
                    <RNText style={[styles.chipText, selectedPreset === p.nativeIndex && styles.chipTextActive]}>
                      {p.label}
                    </RNText>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.customWrap}>
              <View style={styles.customHead}>
                <RNText style={styles.presetLabel}>{t('setting_equalizer_custom')}</RNText>
                {!showSaveInput && (
                  <TouchableOpacity style={styles.addCell} onPress={() => setShowSaveInput(true)}>
                    <RNText style={styles.addCellText}>{t('setting_equalizer_save_current')}</RNText>
                  </TouchableOpacity>
                )}
              </View>

              {showSaveInput && (
                <View style={styles.saveBox}>
                  <TextInput
                    style={styles.input}
                    value={newName}
                    placeholder={t('setting_equalizer_custom_name_placeholder')}
                    placeholderTextColor={theme['c-font-label']}
                    onChangeText={setNewName}
                    maxLength={20}
                    autoFocus
                  />
                  <View style={styles.saveActions}>
                    <TouchableOpacity style={styles.saveOk} onPress={() => void handleSaveCustom()}>
                      <RNText style={styles.saveBtnText}>{t('setting_equalizer_save')}</RNText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.saveCancel}
                      onPress={() => {
                        setShowSaveInput(false)
                        setNewName('')
                      }}
                    >
                      <RNText style={styles.saveBtnText}>{t('setting_equalizer_cancel')}</RNText>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {customPresets.length > 0 && (
                <View style={styles.presetGrid}>
                  {customPresets.map(cp => (
                    <View
                      key={cp.id}
                      style={[styles.customCell, selectedCustomId === cp.id && styles.customCellActive]}
                    >
                      <TouchableOpacity
                        style={{ width: '100%', alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => void handleCustomPreset(cp)}
                      >
                        <RNText
                          style={[
                            styles.customNameText,
                            selectedCustomId === cp.id && { color: '#fff' },
                          ]}
                          numberOfLines={2}
                          ellipsizeMode="tail"
                        >
                          {cp.name}
                        </RNText>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.customDel}
                        onPress={() => void handleDeleteCustom(cp.id)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <RNText style={styles.customDelText}>×</RNText>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {Array.from({ length: bands }).map((_, i) => (
              <View style={styles.bandRow} key={i}>
                <RNText style={styles.freqText}>{formatFreq(centerFreqs[i])}</RNText>
                <Slider
                  minimumValue={range[0]}
                  maximumValue={range[1]}
                  step={100}
                  value={levels[i] ?? 0}
                  onValueChange={(v: number) => handleBandChange(i, v)}
                />
                <RNText style={styles.dbText}>{formatDb(levels[i] ?? 0)}</RNText>
              </View>
            ))}
          </View>
        )}
      </View>
    </Section>
  )
})
