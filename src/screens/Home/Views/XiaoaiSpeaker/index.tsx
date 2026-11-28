import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useNavActiveId } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface, useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import Input from '@/components/common/Input'
import Slider from '@/components/common/Slider'
import Section from '../Setting/components/Section'
import { EnterAnimProvider } from '../Setting/components/EnterAnim'
import SwitchItem from '../Setting/components/SwitchItem'
import Button from '../Setting/components/Button'
import { SEARCH } from '@/theme/sectionMetrics'
import { createStyle, toast } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import {
  cancelXiaomiVolumeThrottle,
  fetchXiaomiDevices,
  setXiaomiVolume,
  setXiaomiVolumeThrottled,
} from '@/core/xiaomusic/push'
import { XiaomiNotLoggedInError } from '@/core/xiaomusic/xiaomiCloud'
import {
  addXiaomiSeekTraceListener,
  emitXiaomiSeekTrace,
  type XiaomiSeekTraceEntry,
} from '@/core/xiaomusic/seekLog'
import {
  startPolling,
  stopPolling,
  isServiceRunning,
  setKeepAlive,
  type ServiceLogEntry,
  addLogListener,
  removeLogListener,
} from '@/core/xiaoaiService'
import { captureSpeakerVolume, setCastEnabled } from '@/core/xiaomusic/xiaoaiCast'
import { showXiaoaiHelpModal, showXiaoaiDeviceModal } from '@/navigation'
import {
  ensureBatteryOptimizationExempt,
  onXiaoaiSeekLog,
  type XiaoaiSeekLogEvent,
} from '@/utils/nativeModules/utils'

const PLATFORM_OPTIONS = [
  { id: 'wy', label: '网易' },
  { id: 'tx', label: 'QQ' },
  { id: 'kg', label: '酷狗' },
  { id: 'kw', label: '酷我' },
  { id: 'mg', label: '咪咕' },
] as const

type PlatformId = (typeof PLATFORM_OPTIONS)[number]['id']

const PlatformPills = memo(
  ({ value, onChange }: { value: PlatformId; onChange: (value: PlatformId) => void }) => {
    const theme = useTheme()
    const surface = useSurface()
    const { width } = useWindowSize()
    const localStyles = useMemo(() => createScaledStyles(getPageScaleSoft(width)), [width])

    return (
      <View
        style={[
          localStyles.pillShell,
          { backgroundColor: surface.surface, borderColor: surface.border },
        ]}
      >
        {PLATFORM_OPTIONS.map((item) => {
          const selected = item.id === value
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(item.id)}
              style={[localStyles.pill, selected ? { backgroundColor: surface.elevated } : null]}
            >
              <Text
                size={SEARCH.chip.font}
                color={selected ? theme['c-font'] : theme['c-font-label']}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>
    )
  }
)

const XiaoaiSpeakerView = memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const surface = useSurface()

  const xiaomiCookie = useSettingValue('common.xiaomi_cookie')
  const did = useSettingValue('common.xiaomusic_did')
  const enabled = useSettingValue('common.xiaoai_enabled')
  const keepAlive = useSettingValue('common.xiaomi_keep_alive')
  const castEnabled = useSettingValue('common.xiaoai_cast')
  const defaultSource = useSettingValue('common.xiaomi_default_source') as PlatformId
  const speakerVolumeSetting = Number(useSettingValue('common.xiaomi_volume'))
  const speakerVolume =
    Number.isFinite(speakerVolumeSetting) && speakerVolumeSetting >= 0
      ? Math.trunc(speakerVolumeSetting)
      : 100

  const { width: windowW } = useWindowSize()
  const k = getPageScaleSoft(windowW)
  const s = (v: number) => Math.round(v * k)
  const styles = useMemo(() => createScaledStyles(k), [k])

  const [busy, setBusy] = useState(false)
  const [detailLogs, setDetailLogs] = useState<ServiceLogEntry[]>([])
  const [inputText, setInputText] = useState('')
  const [volumePreview, setVolumePreview] = useState(speakerVolume)

  useEffect(() => {
    setVolumePreview(speakerVolume)
  }, [speakerVolume])

  useEffect(() => {
    if (speakerVolumeSetting < 0) void captureSpeakerVolume()
  }, [speakerVolumeSetting])

  const advanceBuffer = useSettingValue('common.xiaomi_advance_buffer') as number
  const [bufferText, setBufferText] = useState(String(advanceBuffer ?? 2))
  useEffect(() => {
    setBufferText(String(advanceBuffer ?? 2))
  }, [advanceBuffer])

  useEffect(() => {
    const handleCookieSet = (cookie: string) => {
      updateSetting({ 'common.xiaomi_cookie': cookie })
    }
    global.app_event.on('xiaomi-cookie-set', handleCookieSet)
    return () => {
      global.app_event.off('xiaomi-cookie-set', handleCookieSet)
    }
  }, [])

  const handleXiaomiCookieChanged = useCallback((text: string) => {
    updateSetting({ 'common.xiaomi_cookie': text })
  }, [])

  const handleDidChanged = useCallback((text: string) => {
    updateSetting({ 'common.xiaomusic_did': text })
  }, [])

  const handleFetchDevices = useCallback(async () => {
    try {
      const devices = await fetchXiaomiDevices()
      if (!devices.length) {
        toast(t('xiaomusic_no_device'))
        return
      }
      toast(`${t('xiaomusic_device_found')}：${devices.map((device) => device.name).join('、')}`)
      void showXiaoaiDeviceModal(devices)
    } catch (err: any) {
      if (err instanceof XiaomiNotLoggedInError) return
      toast(t('xiaomusic_fetch_fail') + (err?.message || String(err)))
    }
  }, [t])

  const handleToggleService = useCallback((value: boolean) => {
    updateSetting({ 'common.xiaoai_enabled': value })
    if (value) {
      if (!isServiceRunning()) startPolling()
      void ensureBatteryOptimizationExempt()
    } else {
      stopPolling()
    }
  }, [])

  const handleToggleKeepAlive = useCallback((value: boolean) => {
    updateSetting({ 'common.xiaomi_keep_alive': value })
    void setKeepAlive(value)
    if (value) void ensureBatteryOptimizationExempt()
  }, [])

  const handleToggleCast = useCallback((value: boolean) => {
    void setCastEnabled(value).then((ok) => {
      updateSetting({ 'common.xiaoai_cast': ok ? value : false })
    })
  }, [])

  const handleSourceChange = useCallback((value: PlatformId) => {
    updateSetting({ 'common.xiaomi_default_source': value })
  }, [])

  const handleVolumeChange = useCallback((value: number) => {
    const volume = Math.trunc(value)
    setVolumePreview(volume)
    setXiaomiVolumeThrottled(volume)
  }, [])

  const handleVolumeComplete = useCallback((value: number) => {
    const volume = Math.trunc(value)
    setVolumePreview(volume)
    cancelXiaomiVolumeThrottle()
    updateSetting({ 'common.xiaomi_volume': volume })
    void setXiaomiVolume(volume)
  }, [])

  const handleBufferChanged = useCallback((text: string) => {
    setBufferText(text)
    const digits = text.replace(/\D/g, '')
    if (digits === '') return
    updateSetting({ 'common.xiaomi_advance_buffer': Math.min(60, parseInt(digits, 10)) })
  }, [])

  const handleXiaomiLogin = useCallback(() => {
    global.app_event.emit('showXiaomiWebLogin')
  }, [])

  const handleShowHelp = useCallback(() => {
    void showXiaoaiHelpModal()
  }, [])

  const handleSend = useCallback(async () => {
    const raw = inputText.trim()
    if (!raw || busy) return
    setInputText('')
    setBusy(true)
    try {
      const { executeTextCommand } = await import('@/core/xiaoaiService')
      await executeTextCommand(raw)
    } finally {
      setBusy(false)
    }
  }, [inputText, busy])

  const navActiveId = useNavActiveId()
  const isPageActive = navActiveId === 'nav_xiaoai'
  const [enterEpoch, setEnterEpoch] = useState(0)
  const prevActiveRef = useRef(isPageActive)
  useEffect(() => {
    if (isPageActive && !prevActiveRef.current) setEnterEpoch((v) => v + 1)
    prevActiveRef.current = isPageActive
  }, [isPageActive])

  useEffect(() => {
    const handler = (entry: ServiceLogEntry) => {
      setDetailLogs((prev) => [...prev.slice(-199), entry])
    }
    addLogListener(handler)
    return () => removeLogListener(handler)
  }, [])

  useEffect(() => {
    return addXiaomiSeekTraceListener((entry: XiaomiSeekTraceEntry) => {
      if (entry.level === 'info') return
      setDetailLogs((previous) => [
        ...previous.slice(-199),
        {
          id: 1_000_000 + entry.id,
          time: entry.time,
          type: entry.level === 'error' ? 'error' : 'info',
          message: `[拖动] ${entry.stage}: ${entry.message}`,
        },
      ])
    })
  }, [])

  useEffect(() => {
    return onXiaoaiSeekLog((event: XiaoaiSeekLogEvent) => {
      emitXiaomiSeekTrace(
        event.traceId,
        event.stage,
        event.message,
        event.stage.includes('failure') ? 'error' : 'info'
      )
    })
  }, [])

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <EnterAnimProvider key={`xiaoai-enter-${enterEpoch}`}>
          <Section title={t('nav_xiaoai')}>
            <SwitchItem
              label={t('xiaomusic_cast_mode')}
              value={castEnabled}
              onChange={handleToggleCast}
            />
            <SwitchItem
              label={t('xiaomusic_voice_order')}
              value={enabled}
              onChange={handleToggleService}
            />
            <SwitchItem
              label={t('xiaomusic_keep_alive')}
              value={keepAlive}
              onChange={handleToggleKeepAlive}
            />
            <View style={styles.divider} />
            <View style={styles.volumeRow}>
              <Text style={styles.settingRowLabel}>{t('xiaomusic_speaker_volume')}</Text>
              <Text size={13} color={theme['c-font-label']}>
                {volumePreview}
              </Text>
            </View>
            <View style={styles.volumeSlider}>
              <Slider
                minimumValue={0}
                maximumValue={100}
                step={1}
                value={speakerVolume}
                onValueChange={handleVolumeChange}
                onSlidingComplete={handleVolumeComplete}
              />
            </View>
            <View style={styles.divider} />
            <View style={styles.settingRow}>
              <Text style={styles.settingRowLabel}>{t('xiaomusic_buffer_speed')}</Text>
              <View
                style={[
                  styles.numberBox,
                  { backgroundColor: surface.surface, borderColor: surface.border },
                ]}
              >
                <TextInput
                  style={[styles.numberInput, { color: theme['c-font'] }]}
                  value={bufferText}
                  onChangeText={handleBufferChanged}
                  placeholder="2"
                  placeholderTextColor={theme['c-font-label']}
                  keyboardType="number-pad"
                  returnKeyType="done"
                />
              </View>
              <Text size={13} color={theme['c-font-label']}>
                {t('xiaomusic_seconds')}
              </Text>
            </View>
          </Section>

          <Section title="语音点播">
            <Text style={styles.fieldLabel} color={theme['c-font-label']} size={12}>
              {t('xiaomusic_default_source')}
            </Text>
            <PlatformPills value={defaultSource || 'wy'} onChange={handleSourceChange} />
          </Section>

          <Section title="小米账号">
            <Text style={styles.fieldLabel} color={theme['c-font-label']} size={12}>
              {t('setting_basic_xiaomi_cookie')}
            </Text>
            <View
              style={[
                styles.field,
                { backgroundColor: surface.surface, borderColor: surface.border },
              ]}
            >
              <Input
                value={xiaomiCookie}
                onChangeText={handleXiaomiCookieChanged}
                placeholder={t('setting_basic_xiaomi_cookie_placeholder')}
              />
            </View>
            <Text style={styles.fieldLabel} color={theme['c-font-label']} size={12}>
              {t('xiaomusic_did')}
            </Text>
            <View
              style={[
                styles.field,
                { backgroundColor: surface.surface, borderColor: surface.border },
              ]}
            >
              <Input
                value={did}
                onChangeText={handleDidChanged}
                placeholder={t('xiaomusic_did_placeholder')}
              />
            </View>
            <View style={styles.actionRow}>
              <Button onPress={handleXiaomiLogin}>小米登录</Button>
              <Button onPress={handleFetchDevices}>{t('xiaomusic_fetch_devices')}</Button>
              <Button onPress={handleShowHelp}>{t('xiaomusic_help')}</Button>
            </View>
          </Section>

          <Section title="指令与日志">
            <View style={styles.chatRow}>
              <View
                style={[
                  styles.chatField,
                  { backgroundColor: surface.surface, borderColor: surface.border },
                ]}
              >
                <Input
                  value={inputText}
                  onChangeText={setInputText}
                  placeholder={t('xiaomusic_cmd_placeholder')}
                  returnKeyType="send"
                  onSubmitEditing={handleSend}
                  editable={!busy}
                />
              </View>
              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: theme['c-button-background'],
                    opacity: busy || !inputText.trim() ? 0.5 : 1,
                  },
                ]}
                onPress={handleSend}
                disabled={busy || !inputText.trim()}
                activeOpacity={0.6}
              >
                <Text size={14} color={theme['c-button-font']}>
                  {t('xiaomusic_send')}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.logShell, { backgroundColor: theme['c-surface-elevated'] }]}>
              <View style={styles.logHeader}>
                <Text size={12} color={theme['c-font-label']}>
                  {t('xiaomusic_log_title')}
                </Text>
                <TouchableOpacity onPress={() => setDetailLogs([])} activeOpacity={0.5}>
                  <Text size={12} color={theme['c-primary']}>
                    {t('xiaomusic_clear')}
                  </Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.logScroll} nestedScrollEnabled>
                {detailLogs.length === 0 ? (
                  <Text style={styles.logEmpty} size={12}>
                    {t('xiaomusic_log_empty')}
                  </Text>
                ) : (
                  detailLogs
                    .slice()
                    .reverse()
                    .map((entry) => (
                      <View key={entry.id} style={styles.logEntry}>
                        <Text
                          selectable
                          style={[
                            styles.logEntryTime,
                            {
                              color:
                                entry.type === 'error'
                                  ? '#e74c3c'
                                  : entry.type === 'push'
                                    ? '#27ae60'
                                    : entry.type === 'search'
                                      ? '#2980b9'
                                      : entry.type === 'cmd'
                                        ? '#8e44ad'
                                        : theme['c-font-label'],
                            },
                          ]}
                        >
                          [{entry.time}]
                        </Text>
                        {entry.message.split('\n').map((line, i) => (
                          <Text
                            key={i}
                            selectable
                            color={theme['c-font-label']}
                            style={[
                              styles.logEntryMsg,
                              line.startsWith('URL:') && styles.logEntryUrl,
                            ]}
                          >
                            {line}
                          </Text>
                        ))}
                      </View>
                    ))
                )}
              </ScrollView>
            </View>
          </Section>

          <View style={{ height: s(40) }} />
        </EnterAnimProvider>
      </ScrollView>
    </View>
  )
})

export default XiaoaiSpeakerView

function createScaledStyles(k: number): typeof styles {
  if (k <= 1) return styles
  const source = styles as unknown as Record<string, Record<string, unknown>>
  const out: Record<string, Record<string, unknown>> = {}
  for (const key of Object.keys(source)) {
    const dst: Record<string, unknown> = {}
    for (const [prop, value] of Object.entries(source[key])) {
      dst[prop] =
        typeof value !== 'number' || !Number.isFinite(value) || value <= 1.5
          ? value
          : Math.round(value * k)
    }
    out[key] = dst
  }
  return out as unknown as typeof styles
}

const styles = createStyle({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 12,
    paddingTop: 12,
  },

  fieldLabel: {
    paddingHorizontal: 16,
    marginBottom: 6,
    marginTop: 4,
  },
  field: {
    marginHorizontal: 16,
    marginBottom: 14,
    height: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 2,
  },

  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  settingRowLabel: {
    flex: 1,
  },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 6,
  },
  volumeSlider: {
    paddingHorizontal: 12,
    height: 44,
    justifyContent: 'center',
  },
  numberBox: {
    width: 56,
    height: 32,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  numberInput: {
    padding: 0,
    fontSize: 14,
    textAlign: 'center',
    height: 30,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(128,128,128,0.25)',
    marginHorizontal: 16,
    marginVertical: 4,
  },

  pillShell: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 3,
    borderRadius: SEARCH.chip.radius,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pill: {
    flexGrow: 1,
    height: 34,
    borderRadius: SEARCH.chip.radius,
    paddingHorizontal: SEARCH.chip.paddingH,
    alignItems: 'center',
    justifyContent: 'center',
  },

  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 12,
  },
  chatField: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  sendBtn: {
    height: 40,
    borderRadius: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  logShell: {
    marginHorizontal: 16,
    height: 232,
    borderRadius: 10,
    overflow: 'hidden',
  },
  logHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  logScroll: {
    paddingHorizontal: 12,
    flex: 1,
  },
  logEmpty: {
    textAlign: 'center',
    paddingVertical: 28,
    opacity: 0.6,
  },
  logEntry: {
    marginBottom: 6,
  },
  logEntryTime: {
    fontSize: 10,
    fontFamily: 'monospace',
    marginBottom: 1,
  },
  logEntryMsg: {
    fontSize: 11,
    lineHeight: 16,
    fontFamily: 'monospace',
  },
  logEntryUrl: {
    fontSize: 10,
    color: '#5dade2',
    lineHeight: 14,
  },
})
