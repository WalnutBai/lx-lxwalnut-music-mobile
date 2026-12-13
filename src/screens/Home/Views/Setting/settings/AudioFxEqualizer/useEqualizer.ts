import { useCallback, useEffect, useMemo, useState } from 'react'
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

export const STEP = 100

const formatFreq = (freq: number): string => {
  if (freq >= 1000) {
    const k = freq / 1000
    return `${Number.isInteger(k) ? k : k.toFixed(1)}kHz`
  }
  return `${freq}Hz`
}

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

export default function useEqualizer() {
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

  const freqs = useMemo(
    () =>
      Array.from({ length: bands }, (_, i) => {
        const freq = centerFreqs[i]
        return freq == null ? '--' : formatFreq(freq)
      }),
    [bands, centerFreqs]
  )

  const presetName = useMemo(() => {
    if (selectedCustomId) {
      return customPresets.find((c) => c.id === selectedCustomId)?.name ?? ''
    }
    return selectedPreset >= 0 ? getPresetNameCn(selectedPreset) : ''
  }, [selectedCustomId, customPresets, selectedPreset])

  return {
    status,
    enabled,
    bands,
    range,
    levels,
    presets,
    selectedPreset,
    customPresets,
    selectedCustomId,
    showSaveInput,
    newName,
    setShowSaveInput,
    setNewName,
    handleToggle,
    handleBandChange,
    handlePreset,
    handleCustomPreset,
    handleSaveCustom,
    handleDeleteCustom,
    retry: init,
    freqs,
    presetName,
  }
}
