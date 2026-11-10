import { memo, useCallback, useEffect, useState } from 'react'
import { View, Switch, TouchableOpacity, TextInput } from 'react-native'

import Section from '../../components/Section'
import Slider from '@/components/common/Slider'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang/i18n'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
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
import { logError } from '@/utils/audioFxLog'

type Status = 'loading' | 'ready' | 'error' | 'unsupported'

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

const normalizeFreq = (raw: number): number => {
  return raw > 20000 ? raw / 1000 : raw
}

const PRESET_NAMES_CN = [
  '默认',
  '古典',
  '舞曲',
  '平直',
  '民谣',
  '重金属',
  '嘻哈',
  '爵士',
  '流行',
  '摇滚',
]
const PRESET_ANCHORS = [
  [0, 0, 0, 0, 0],
  [100, 100, 0, 100, 100],
  [300, 0, -100, 0, 0],
  [0, 0, 0, 0, 0],
  [100, 0, 0, 0, 100],
  [200, 0, -100, 0, 200],
  [300, 100, 0, 0, 0],
  [200, 0, 0, 0, 200],
  [0, 100, 200, 100, 0],
  [200, 0, -100, 0, 200],
]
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

  const updateSnapshot = useCallback((patch: Partial<EqSnapshot>) => {
    if (!eqSnapshot) return
    eqSnapshot = { ...eqSnapshot, ...patch }
  }, [])

  const init = useCallback(async () => {
    if (!isSupported()) {
      setStatus('unsupported')
      return
    }
    if (eqSnapshot) {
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
      const sid = await getPlayerSessionId()
      if (sid > 0) {
        setSessionId(sid)
      }
      const bandCount = await getNumberOfBands()
      if (bandCount <= 0) {
        logError('eq_init_failed stage=get_bands reason=empty_result')
        throw new Error('no bands')
      }
      const [min, max] = await getBandLevelRange()
      const freqs: number[] = []
      for (let i = 0; i < bandCount; i++) {
        const raw = await getCenterFreq(i)
        freqs.push(normalizeFreq(raw))
      }

      const presetCount = await getNumberOfPresets()
      const presetList: { label: string; nativeIndex: number }[] = []
      for (let i = 0; i < presetCount; i++) {
        const label = getPresetNameCn(i)
        if (label === '平直') continue
        presetList.push({ label, nativeIndex: i })
      }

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

      if (saved) {
        setEnabled(saved.enabled)
        if (saved.preset >= 0) {
          usePreset(saved.preset)
        }
        const n = Math.min(saved.levels.length, bandCount)
        for (let i = 0; i < n; i++) setBandLevel(i, saved.levels[i])
      }
    } catch (e: any) {
      logError(
        `eq_init_failed stage=config_load code=${e?.code ?? 'unknown'} reason=${e?.message ?? 'unknown'}`
      )
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    void init()
    const unsub = onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        void applySavedEq()
      }
    })
    return () => {
      unsub()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init])

  const handleToggle = useCallback(
    (value: boolean) => {
      setEnabledState(value)
      setEnabled(value)
      void saveEqConfig({
        enabled: value,
        preset: selectedPreset,
        levels,
        customId: selectedCustomId ?? undefined,
      })
      updateSnapshot({ enabled: value })
    },
    [selectedPreset, levels, selectedCustomId, updateSnapshot]
  )

  const handleBandChange = useCallback(
    (index: number, value: number) => {
      const rounded = Math.round(value / 100) * 100
      setLevels((prev) => {
        const next = [...prev]
        next[index] = rounded
        void saveEqConfig({ enabled, preset: -1, levels: next })
        updateSnapshot({ levels: next, selectedPreset: -1, selectedCustomId: null })
        return next
      })
      setSelectedPreset(-1)
      setSelectedCustomId(null)
      setBandLevel(index, rounded)
    },
    [enabled, updateSnapshot]
  )

  const handlePreset = useCallback(
    async (index: number) => {
      const fallback = resampleCurve(PRESET_ANCHORS[index] ?? [], bands)
      const next: number[] = new Array(bands).fill(0).map((_, i) => fallback[i] ?? 0)
      try {
        const res = await getPresetLevels(index)
        if (res.applied && res.levels.length === bands) {
          for (let i = 0; i < bands; i++) next[i] = res.levels[i]
        } else {
          logError(
            `eq_apply_skipped stage=use_preset preset=${index} reason=unsupported action=use_builtin_curve`
          )
        }
      } catch (e: any) {
        logError(
          `eq_preset_levels_failed stage=get_preset_levels code=${e?.code ?? 'unknown'} reason=${e?.message ?? 'unknown'}`
        )
      }
      try {
        for (let i = 0; i < bands; i++) setBandLevel(i, next[i] ?? 0)
      } catch (e: any) {
        logError(`eq_apply_failed stage=set_band_levels reason=${e?.message ?? 'unknown'}`)
      }
      setLevels(next)
      setSelectedPreset(index)
      setSelectedCustomId(null)
      void saveEqConfig({ enabled, preset: index, levels: next })
      updateSnapshot({ levels: next, selectedPreset: index, selectedCustomId: null })
    },
    [enabled, levels, bands, updateSnapshot]
  )

  const handleCustomPreset = useCallback(
    async (cp: CustomPreset) => {
      const next = resampleTo(cp.levels, bands)
      for (let i = 0; i < bands; i++) setBandLevel(i, next[i] ?? 0)
      setLevels(next)
      setSelectedCustomId(cp.id)
      setSelectedPreset(-1)
      void saveEqConfig({ enabled, preset: -1, levels: next, customId: cp.id })
      updateSnapshot({ levels: next, selectedCustomId: cp.id, selectedPreset: -1 })
    },
    [bands, enabled, updateSnapshot]
  )

  const handleSaveCustom = useCallback(async () => {
    const name = newName.trim()
    if (!name) return
    const cp = await saveCustomPreset(name, levels, bands)
    setCustomPresets((prev) => {
      const next = [...prev, cp]
      updateSnapshot({ customPresets: next })
      return next
    })
    setSelectedCustomId(cp.id)
    setSelectedPreset(-1)
    setShowSaveInput(false)
    setNewName('')
    void saveEqConfig({ enabled, preset: -1, levels, customId: cp.id })
    updateSnapshot({ selectedCustomId: cp.id, selectedPreset: -1 })
  }, [newName, levels, bands, enabled, updateSnapshot])

  const handleDeleteCustom = useCallback(
    async (id: string) => {
      await deleteCustomPreset(id)
      setCustomPresets((prev) => {
        const next = prev.filter((c) => c.id !== id)
        updateSnapshot({ customPresets: next })
        return next
      })
      if (selectedCustomId === id) {
        setSelectedCustomId(null)
        void saveEqConfig({ enabled, preset: -1, levels })
        updateSnapshot({ selectedCustomId: null })
      }
    },
    [selectedCustomId, enabled, levels, updateSnapshot]
  )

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
          <Text style={styles.hint}>{t('setting_equalizer_not_supported')}</Text>
        )}

        {status === 'error' && (
          <View>
            <Text style={styles.hint}>{t('setting_equalizer_play_hint')}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void init()}>
              <Text style={styles.retryText}>{t('setting_equalizer_retry')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {status === 'loading' && <Text style={styles.hint}>{t('setting_equalizer_loading')}</Text>}

        {status === 'ready' && (
          <View>
            <View style={styles.row}>
              <Text style={styles.label}>{t('setting_equalizer_enable')}</Text>
              <Switch
                value={enabled}
                onValueChange={handleToggle}
                thumbColor={enabled ? '#fff' : '#f4f3f4'}
              />
            </View>

            <View style={styles.presetWrap}>
              <Text style={styles.presetLabel}>{t('setting_equalizer_preset')}</Text>
              <View style={styles.presetGrid}>
                {presets.map((p) => (
                  <TouchableOpacity
                    key={p.nativeIndex}
                    style={[
                      styles.presetCell,
                      selectedPreset === p.nativeIndex && styles.chipActive,
                    ]}
                    onPress={() => void handlePreset(p.nativeIndex)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selectedPreset === p.nativeIndex && styles.chipTextActive,
                      ]}
                    >
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.customWrap}>
              <View style={styles.customHead}>
                <Text style={styles.presetLabel}>{t('setting_equalizer_custom')}</Text>
                {!showSaveInput && (
                  <TouchableOpacity style={styles.addCell} onPress={() => setShowSaveInput(true)}>
                    <Text style={styles.addCellText}>{t('setting_equalizer_save_current')}</Text>
                  </TouchableOpacity>
                )}
              </View>

              {showSaveInput && (
                <View style={styles.saveBox}>
                  <TextInput
                    style={[
                      styles.input,
                      // 跟随主题自定义字体
                      theme['font-family'] ? { fontFamily: CUSTOM_FONT_FAMILY } : null,
                    ]}
                    value={newName}
                    placeholder={t('setting_equalizer_custom_name_placeholder')}
                    placeholderTextColor={theme['c-font-label']}
                    placeholderTextStyle={
                      theme['font-family'] ? { fontFamily: CUSTOM_FONT_FAMILY } : undefined
                    }
                    onChangeText={setNewName}
                    maxLength={20}
                    autoFocus
                  />
                  <View style={styles.saveActions}>
                    <TouchableOpacity style={styles.saveOk} onPress={() => void handleSaveCustom()}>
                      <Text style={styles.saveBtnText}>{t('setting_equalizer_save')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.saveCancel}
                      onPress={() => {
                        setShowSaveInput(false)
                        setNewName('')
                      }}
                    >
                      <Text style={styles.saveBtnText}>{t('setting_equalizer_cancel')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {customPresets.length > 0 && (
                <View style={styles.presetGrid}>
                  {customPresets.map((cp) => (
                    <View
                      key={cp.id}
                      style={[
                        styles.customCell,
                        selectedCustomId === cp.id && styles.customCellActive,
                      ]}
                    >
                      <TouchableOpacity
                        style={{ width: '100%', alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => void handleCustomPreset(cp)}
                      >
                        <Text
                          style={[
                            styles.customNameText,
                            selectedCustomId === cp.id && { color: '#fff' },
                          ]}
                          numberOfLines={2}
                          ellipsizeMode="tail"
                        >
                          {cp.name}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.customDel}
                        onPress={() => void handleDeleteCustom(cp.id)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Text style={styles.customDelText}>×</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {Array.from({ length: bands }).map((_, i) => (
              <View style={styles.bandRow} key={i}>
                <Text style={styles.freqText}>{formatFreq(centerFreqs[i])}</Text>
                <Slider
                  minimumValue={range[0]}
                  maximumValue={range[1]}
                  step={100}
                  value={levels[i] ?? 0}
                  onValueChange={(v: number) => handleBandChange(i, v)}
                />
                <Text style={styles.dbText}>{formatDb(levels[i] ?? 0)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Section>
  )
})
