import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View, TouchableOpacity, FlatList } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import Input from '@/components/common/Input'
import Button from '../Setting/components/Button'
import CheckBoxItem from '../Setting/components/CheckBoxItem'
import { SectionCard } from '../Setting/components/Section'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { scaleSizeH, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { Icon } from '@/components/common/Icon'
import Clipboard from '@react-native-clipboard/clipboard'
import { SvgIcon } from '@/components/common/SvgIcon'
import Image from '@/components/common/Image'
import Slider from '@/components/common/Slider'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import playerState from '@/store/player/state'
import {
  addXiaomiProgressListener,
  fetchXiaomiDevices,
  stopXiaomiSpeaker,
  resumeXiaomiSpeaker,
  fetchXiaomiPlayerStatus,
  getXiaomiPlaybackProgress,
  setXiaomiVolume,
  type XiaomiPlaybackProgress,
} from '@/core/xiaomusic/push'
import { XiaomiNotLoggedInError, isGetStatusCloudFailing } from '@/core/xiaomusic/xiaomiCloud'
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
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import { formatPlayTime } from '@/utils/common'
import { showXiaoaiHelpModal, showXiaoaiDeviceModal } from '@/navigation'
import {
  ensureBatteryOptimizationExempt,
  onXiaoaiSeekLog,
  type XiaoaiSeekLogEvent,
} from '@/utils/nativeModules/utils'
type ActiveTab = 'config' | 'list'

// 兼容两种 interval 格式：
// - 秒数（网易云/TX 等，数字或数字字符串）→ 格式化为 mm:ss
// - 已格式化的 mm:ss 字符串（酷狗等，kg 源用 formatPlayTime 生成）→ 直接使用
// 再兜底 metadata.musicInfo.interval（本地歌曲）
const getDurationText = (musicInfo: any): string => {
  const raw = musicInfo?.interval ?? musicInfo?.metadata?.musicInfo?.interval
  if (raw == null || raw === '') return '--/--'
  const str = String(raw).trim()
  if (/^\d{1,2}(:\d{2}){1,2}$/.test(str)) return str
  const sec = Number(str)
  if (Number.isFinite(sec) && sec > 0) return formatPlayTime(sec)
  return '--/--'
}

const SOURCE_NAMES: Record<string, string> = {
  wy: '网易',
  tx: 'QQ',
  kg: '酷狗',
  kw: '酷我',
  mg: '咪咕',
}
const SOURCE_COLORS: Record<string, string> = {
  wy: '#d43c33',
  tx: '#f5d000',
  kw: '#5ec75e',
  kg: '#2196F3',
  mg: '#f06292',
}

const XiaoaiSpeakerView = memo(({ pillTabs = false }: { pillTabs?: boolean }) => {
  const t = useI18n()
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()

  const xiaomiCookie = useSettingValue('common.xiaomi_cookie')
  const did = useSettingValue('common.xiaomusic_did')
  const enabled = useSettingValue('common.xiaoai_enabled')
  const keepAlive = useSettingValue('common.xiaomi_keep_alive')
  const defaultSourceSetting = useSettingValue('common.xiaomi_default_source') as string
  const cardBgOpacity = useSettingValue('common.xiaomusic_card_bg_opacity') as number

  const [activeTab, setActiveTab] = useState<ActiveTab>('list')
  const { width: windowW } = useWindowSize()
  // 整页等比缩放（阻尼版，基准 = 用户手机横屏实测宽 869dp，见 getPageScaleSoft）：
  // 手机（≤869dp）k=1，全部数值与原状逐像素一致；车机/投屏（>869dp）
  // 整页（播放卡片/歌曲列表/间距/字号）同乘一个系数，只取超出部分的一半
  // （全量放大被反馈过大）：车机 1646dp → k≈1.45
  const k = getPageScaleSoft(windowW)
  const s = (v: number) => Math.round(v * k)
  // 播放器卡片单独再降一档（用户反馈卡片仍过大）：在页面 k 基础上
  // 对超出 1 的部分再取一半，车机 1646dp：页面 1.45 → 卡片 ≈1.22
  const playerK = 1 + (k - 1) / 2
  // k>1 时使用与手机布局成比例的整页样式（createScaledStyles 见文件底部）
  const styles = useMemo(() => createScaledStyles(k, playerK), [k, playerK])
  const [statusText, setStatusText] = useState('')
  const [busy, setBusy] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [volume, setVolume] = useState(50)
  const [playbackProgress, setPlaybackProgress] = useState<XiaomiPlaybackProgress>(
    getXiaomiPlaybackProgress()
  )
  const [seekPreview, setSeekPreview] = useState<number | null>(null)

  const [updateTick, setUpdateTick] = useState(0)
  const flatListRef = useRef<FlatList>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const SONG_ITEM_HEIGHT = k > 1 ? Math.round(56 * k) : 56
  const [detailLogs, setDetailLogs] = useState<ServiceLogEntry[]>([])

  const advanceBufferSetting = useSettingValue('common.xiaomi_advance_buffer') as number
  const [bufferText, setBufferText] = useState(String(advanceBufferSetting ?? 2))
  useEffect(() => {
    setBufferText(String(advanceBufferSetting ?? 2))
  }, [advanceBufferSetting])
  const [cardOpacityPreview, setCardOpacityPreview] = useState(cardBgOpacity)
  useEffect(() => {
    setCardOpacityPreview(cardBgOpacity)
  }, [cardBgOpacity])

  // 跟随主题内容背景色（深色主题下为深色），保留用户可调的卡片背景不透明度
  const contentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
  const bgMatch = contentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  const cardBgRgb = bgMatch ? `${bgMatch[1]}, ${bgMatch[2]}, ${bgMatch[3]}` : '255, 255, 255'

  const nowPlaying = useMemo(() => playlistService.getDisplaySong(), [updateTick])
  const currentInfo = useMemo(() => playlistService.getCurrent(), [updateTick])
  const trackIndex = currentInfo?.index ?? 0
  const trackTotal = currentInfo?.total ?? 0
  const playlistName = currentInfo?.name ?? ''
  const playlistSongs = useMemo(() => {
    const songs = playlistService.getPlaylistSongs()
    return songs.map((item) => ({
      name: item.name,
      singer: item.singer,
      source: item.source,
      duration: getDurationText(item.musicInfo),
    }))
  }, [updateTick])
  const hasPlaylist = playlistService.isPlaylistActive()
  const isDirectSong = playlistService.isDirectSongActive()
  const currentIndex = currentInfo?.index ?? -1
  const playMode = playlistService.getPlayMode()

  const scrollToCurrent = useCallback(() => {
    const cur = playlistService.getCurrent()
    const idx = cur?.index
    if (idx == null || idx < 0 || !flatListRef.current) return
    flatListRef.current.scrollToIndex({ index: idx, animated: false, viewPosition: 0.5 })
  }, [])

  useEffect(() => {
    const handler = () => {
      setUpdateTick((t) => t + 1)
      void fetchXiaomiPlayerStatus()
        .then((s) => setIsPlaying(s?.status === 1))
        .catch(() => {})
    }
    playlistService.addUpdateListener(handler)
    // 强制刷新一次，捕获监听器注册前可能已发生的状态变更
    setUpdateTick((t) => t + 1)
    return () => {
      playlistService.removeUpdateListener(handler)
    }
  }, [])

  useEffect(() => {
    void fetchXiaomiPlayerStatus()
      .then((s) => {
        setIsPlaying(s?.status === 1)
        if (s?.volume != null) setVolume(s.volume)
      })
      .catch(() => {})
    setUpdateTick((t) => t + 1)
  }, [])
  useEffect(() => {
    const remove = addXiaomiProgressListener(setPlaybackProgress)
    const progressTimer = setInterval(() => {
      setPlaybackProgress(getXiaomiPlaybackProgress())
    }, 250)
    let statusTimer: ReturnType<typeof setInterval> | null = null
    let consecutiveFails = 0
    const MAX_FAILS = 3
    const pollStatus = () => {
      void fetchXiaomiPlayerStatus().then((status) => {
        if (status) {
          setIsPlaying(status.status === 1)
          if (status.volume != null) setVolume(status.volume)
          consecutiveFails = 0
          if (statusTimer == null) {
            statusTimer = setInterval(pollStatus, 1000)
          }
        } else {
          consecutiveFails++
          if (consecutiveFails >= MAX_FAILS) {
            if (statusTimer != null) { clearInterval(statusTimer); statusTimer = null }
          }
        }
      })
    }
    statusTimer = setInterval(pollStatus, 1000)
    return () => {
      remove()
      clearInterval(progressTimer)
      if (statusTimer != null) clearInterval(statusTimer)
    }
  }, [])

  const handleXiaomiCookieChanged = useCallback(
    (text: string) => {
      updateSetting({ 'common.xiaomi_cookie': text })
      if (text && text.length > 50) {
        toast(t('setting_basic_xiaomi_cookie') + ' ' + t('saved'))
      }
    },
    [t]
  )

  useEffect(() => {
    const handleCookieSet = (cookie: string) => {
      updateSetting({ 'common.xiaomi_cookie': cookie })
    }
    global.app_event.on('xiaomi-cookie-set', handleCookieSet)
    return () => {
      global.app_event.off('xiaomi-cookie-set', handleCookieSet)
    }
  }, [])

  const handleFetchDevices = useCallback(async () => {
    try {
      const devices = await fetchXiaomiDevices()
      if (!devices.length) {
        setStatusText(t('xiaomusic_no_device'))
        toast(t('xiaomusic_no_device'))
        return
      }
      const msg = `${t('xiaomusic_device_found')}：${devices.map((d) => d.name).join('、')}`
      setStatusText(msg)
      toast(msg)
      // 无论单台还是多台，都弹出设备列表让用户确认要控制的音箱
      void showXiaoaiDeviceModal(devices)
    } catch (err: any) {
      // 未登录/未配置小米账号：静默处理，不弹「获取设备列表失败…」提示
      if (err instanceof XiaomiNotLoggedInError) return
      const detail = t('xiaomusic_fetch_fail') + (err?.message || String(err))
      setStatusText(detail)
      toast(detail)
    }
  }, [t])

  const handleDidChanged = useCallback((text: string) => {
    updateSetting({ 'common.xiaomusic_did': text })
  }, [])

  const handleToggleService = useCallback((value: boolean) => {
    updateSetting({ 'common.xiaoai_enabled': value })
    if (value) {
      if (!isServiceRunning()) startPolling()
      // 请求忽略电池优化（Doze 白名单），避免锁屏静置后网络被系统挂起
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

  const handleBufferChanged = useCallback((text: string) => {
    setBufferText(text)
    const digits = text.replace(/\D/g, '')
    if (digits === '') return
    const n = Math.max(0, Math.min(60, parseInt(digits, 10)))
    updateSetting({ 'common.xiaomi_advance_buffer': n })
  }, [])

  const handleXiaomiLogin = useCallback(() => {
    global.app_event.emit('showXiaomiWebLogin')
  }, [])

  const handleShowHelp = useCallback(() => {
    void showXiaoaiHelpModal()
  }, [])

  const handleTogglePlay = useCallback(async () => {
    setBusy(true)
    try {
      toast(t(isPlaying ? 'xiaomusic_toggle_playing' : 'xiaomusic_toggle_paused'))
      if (isPlaying) {
        await stopXiaomiSpeaker()
        playlistService.pauseAdvanceTimer()
        setIsPlaying(false)
      } else {
        await resumeXiaomiSpeaker()
        playlistService.resumeAdvanceTimer()
        setIsPlaying(true)
      }
    } catch (err: any) {
      toast(t('xiaomusic_op_fail') + (err?.message || ''))
    } finally {
      setBusy(false)
    }
  }, [isPlaying])

  const handlePrev = useCallback(async () => {
    setBusy(true)
    try {
      await playlistService.playPrev()
    } catch (err: any) {
      toast(err?.message || t('xiaomusic_first_song'))
    } finally {
      setBusy(false)
    }
  }, [])

  const handleNext = useCallback(async () => {
    setBusy(true)
    try {
      await playlistService.playNext()
    } catch (err: any) {
      toast(err?.message || t('xiaomusic_last_song'))
    } finally {
      setBusy(false)
    }
  }, [])

  const handleAddToPlaylist = useCallback(() => {
    const current = playlistService.getCurrent()
    if (!current) return
    const musicInfo = current.song.musicInfo
    musicAddModalRef.current?.show({
      musicInfo,
      isMove: false,
      listId: musicInfo.id,
    })
  }, [])

  const handleCycleMode = useCallback(() => {
    playlistService.cyclePlayMode()
    setUpdateTick((t) => t + 1)
  }, [])

  const handleStatus = useCallback(async () => {
    setBusy(true)
    try {
      const s = await fetchXiaomiPlayerStatus()
      if (!s) {
        setStatusText(t('xiaomusic_status_err'))
        return
      }
      const playing = s.status === 1
      const stateLabel = playing
        ? t('xiaomusic_status_playing')
        : `${t('xiaomusic_status_stopped')} (status ${s.status})`
      const vol = s.volume ?? 0
      setStatusText(`${stateLabel} · ${t('xiaomusic_status_volume')} ${vol}`)
    } finally {
      setBusy(false)
    }
  }, [t])

  const handleVolume = useCallback(async (delta: number) => {
    try {
      const cur = Number((await fetchXiaomiPlayerStatus())?.volume ?? 0)
      const next = Math.max(0, Math.min(100, cur + delta))
      await setXiaomiVolume(next)
      setVolume(next)
    } catch {}
  }, [])

  const handleVolumeSlider = useCallback(async (val: number) => {
    setVolume(val)
    try {
      await setXiaomiVolume(val)
    } catch {}
  }, [])
  const handleSeekComplete = useCallback(async (value: number) => {
    setBusy(true)
    try {
      await playlistService.seekCurrent(value)
      setPlaybackProgress(getXiaomiPlaybackProgress())
    } catch (error: unknown) {
      toast(error instanceof Error ? error.message : String(error))
    } finally {
      setSeekPreview(null)
      setBusy(false)
    }
  }, [])

  const [inputText, setInputText] = useState('')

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

  const handlePushSong = useCallback(async (index: number) => {
    setBusy(true)
    try {
      await playlistService.playIndex(index)
      toast(t('xiaomusic_pushed'))
    } catch (err: any) {
      toast(t('xiaomusic_push_fail') + (err?.message || String(err)))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    const handler = (entry: ServiceLogEntry) => {
      setDetailLogs((prev) => [...prev.slice(-199), entry])
    }
    addLogListener(handler)
    return () => removeLogListener(handler)
  }, [])
  useEffect(() => {
    return addXiaomiSeekTraceListener((entry: XiaomiSeekTraceEntry) => {
      setDetailLogs((previous) => [
        ...previous.slice(-199),
        {
          id: 1_000_000 + entry.id,
          time: entry.time,
          type: entry.level === 'error' ? 'error' : 'info',
          message: `[小爱拖动][${entry.traceId}] ${entry.stage}\n${entry.message}`,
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

  const renderSongItem = ({
    item,
    index,
  }: {
    item: { name: string; singer: string; source: string; duration: string }
    index: number
  }) => {
    const isCurrent = index === currentIndex && hasPlaylist
    return (
      <TouchableOpacity
        style={[styles.songRow, { borderBottomColor: theme['c-divider'] || '#eee' }]}
        onPress={() => handlePushSong(index)}
        activeOpacity={0.5}
      >
        <View style={styles.songIndex}>
          <Text style={[styles.songIndexText, isCurrent && styles.songIndexActive]}>
            {isCurrent ? '▶' : `${index + 1}`}
          </Text>
        </View>
        <View style={styles.songInfo}>
          <Text style={[styles.songName, isCurrent && styles.songNameActive]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.songSinger} numberOfLines={1}>
            {item.singer}
          </Text>
        </View>
        <Text style={styles.songDuration}>{item.duration}</Text>
        {item.source ? (
          <View
            style={[styles.sourceBadge, { backgroundColor: SOURCE_COLORS[item.source] || '#999' }]}
          >
            <Text style={styles.sourceBadgeText}>{SOURCE_NAMES[item.source] || item.source}</Text>
          </View>
        ) : null}
      </TouchableOpacity>
    )
  }

  const renderConfig = () => (
    <ScrollView style={styles.scrollContent}>
      <View style={styles.configCards}>
        <SectionCard contentStyle={styles.configCard}>
          <Text style={styles.cardTitle}>小米账号</Text>
          <Text style={styles.cardDescription}>登录小米账号并维护小爱协同 Cookie</Text>
          <View style={styles.cardInput}>
            <Input
              value={xiaomiCookie}
              onChangeText={handleXiaomiCookieChanged}
              placeholder={t('setting_basic_xiaomi_cookie_placeholder')}
            />
          </View>
          <Text style={styles.cardSubTitle}>{t('xiaomusic_did')}</Text>
          <Text style={styles.cardDescription}>选择并保存需要控制的小爱音箱设备</Text>
          <View style={styles.cardInput}>
            <Input
              value={did}
              onChangeText={handleDidChanged}
              placeholder={t('xiaomusic_did_placeholder')}
            />
          </View>
          <View style={styles.cardActions}>
            <Button onPress={handleXiaomiLogin}>小米登录</Button>
            <Button onPress={handleFetchDevices}>{t('xiaomusic_fetch_devices')}</Button>
            <Button onPress={handleShowHelp}>{t('xiaomusic_help')}</Button>
          </View>
        </SectionCard>

        <SectionCard contentStyle={styles.configCard}>
          <Text style={styles.cardTitle}>小爱账号</Text>
          <Text style={styles.cardDescription}>控制语音服务与后台保活状态</Text>
          <CheckBoxItem
            check={enabled}
            label={t('xiaomusic_voice_order')}
            onChange={handleToggleService}
          />
          <CheckBoxItem
            check={keepAlive}
            label={t('xiaomusic_keep_alive')}
            onChange={handleToggleKeepAlive}
          />
        </SectionCard>

        <SectionCard contentStyle={styles.configCard}>
          <Text style={styles.cardTitle}>音乐平台</Text>
          <Text style={styles.cardDescription}>选择小爱协同默认使用的在线音乐平台</Text>
          <View style={styles.platformCards}>
            {(['wy', 'tx', 'kg', 'kw', 'mg'] as const).map((platform) => {
              const names = {
                wy: '网易音乐',
                tx: 'QQ音乐',
                kg: '酷狗音乐',
                kw: '酷我音乐',
                mg: '咪咕音乐',
              }
              const active = (defaultSourceSetting || 'wy') === platform
              return (
                <TouchableOpacity
                  key={platform}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.platformCard,
                    {
                      borderColor: active
                        ? SOURCE_COLORS[platform] || theme['c-primary-font-active']
                        : theme['c-border-background'],
                      backgroundColor: active
                        ? SOURCE_COLORS[platform] || '#4A90D9'
                        : 'transparent',
                    },
                  ]}
                  onPress={() => updateSetting({ 'common.xiaomi_default_source': platform })}
                  activeOpacity={0.7}
                >
                  <Text
                    style={styles.platformCardText}
                    color={active ? '#fff' : theme['c-font']}
                    weight={active ? '600' : '400'}
                  >
                    {names[platform]}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        </SectionCard>
      </View>

      <View style={styles.configCardsNoTopPadding}>
        <SectionCard contentStyle={styles.configCard}>
          <View style={styles.bufferRow}>
            <Text style={styles.inputLabel}>{t('xiaomusic_buffer_speed')}</Text>
            <TextInput
              style={[styles.bufferInput, { color: theme['c-font'], borderColor: theme['c-font'] }]}
              value={bufferText}
              onChangeText={handleBufferChanged}
              placeholder="2"
              placeholderTextColor={theme['c-font-label']}
              keyboardType="number-pad"
              returnKeyType="done"
            />
            <Text style={styles.inputLabel}>{t('xiaomusic_seconds')}</Text>
          </View>
          <View style={styles.cardOpacityRow}>
            <Text style={styles.inputLabel}>{t('xiaomusic_card_bg_opacity')}</Text>
            <View style={styles.cardOpacitySlider}>
              <Slider
                minimumValue={0}
                maximumValue={100}
                step={1}
                value={cardBgOpacity}
                onValueChange={(v) => setCardOpacityPreview(v)}
                onSlidingComplete={(v) => updateSetting({ 'common.xiaomusic_card_bg_opacity': v })}
              />
            </View>
            <Text style={styles.inputLabel}>{cardOpacityPreview}</Text>
          </View>
        </SectionCard>
      </View>

      <View style={styles.chatSection}>
        <View style={styles.chatInputRow}>
          <TextInput
            style={[
              styles.chatInput,
              { color: theme['c-font'], borderColor: theme['c-border-background'] },
            ]}
            value={inputText}
            onChangeText={setInputText}
            placeholder={t('xiaomusic_cmd_placeholder')}
            placeholderTextColor={theme['c-font-label']}
            returnKeyType="send"
            onSubmitEditing={handleSend}
            editable={!busy}
          />
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: theme['c-primary'] || '#4A90D9' }]}
            onPress={handleSend}
            disabled={busy || !inputText.trim()}
            activeOpacity={0.5}
          >
            <Text style={styles.sendBtnText}>{t('xiaomusic_send')}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.logViewerFixed}>
          <View
            style={[
              styles.logViewerFixedHeader,
              { borderBottomColor: theme['c-divider'] || '#eee' },
            ]}
          >
            <Text style={styles.logViewerFixedTitle}>{t('xiaomusic_log_title')}</Text>
            <View style={styles.logViewerFixedActions}>
              <TouchableOpacity onPress={() => setDetailLogs([])} activeOpacity={0.5}>
                <Text style={styles.logViewerFixedClear}>{t('xiaomusic_clear')}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <ScrollView style={styles.logViewerFixedScroll} nestedScrollEnabled>
            {detailLogs.length === 0 ? (
              <Text style={styles.logViewerFixedEmpty}>{t('xiaomusic_log_empty')}</Text>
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
                                    : '#888',
                        },
                      ]}
                    >
                      [{entry.time}]
                    </Text>
                    {entry.message.split('\n').map((line, i) => (
                      <Text
                        key={i}
                        selectable
                        style={[styles.logEntryMsg, line.startsWith('URL:') && styles.logEntryUrl]}
                      >
                        {line}
                      </Text>
                    ))}
                  </View>
                ))
            )}
          </ScrollView>
        </View>
      </View>

      {statusText ? <Text style={styles.status}>{statusText}</Text> : null}

      <View style={{ height: s(40) }} />
    </ScrollView>
  )

  const renderList = () => (
    <View style={{ flex: 1 }}>
      <View style={styles.section}>
        <View
          style={[
            styles.playerCard,
            { backgroundColor: `rgba(${cardBgRgb},${cardBgOpacity / 100})` },
          ]}
        >
          <View style={styles.playerCardRow}>
            {nowPlaying ? (
              <Image url={nowPlaying.pic} style={styles.playerCover} />
            ) : (
              <View style={[styles.playerCover, styles.playerCoverEmpty]} />
            )}
            <View style={styles.playerInfo}>
              <View style={styles.playerTitleRow}>
                <TouchableOpacity
                  style={{ flex: 1 }}
                  onPress={() => {
                    if (nowPlaying) {
                      Clipboard.setString(`${nowPlaying.name} - ${nowPlaying.singer}`)
                      toast(t('xiaomusic_copied'))
                    }
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={[styles.playerTitle]} numberOfLines={1}>
                    {nowPlaying ? nowPlaying.name : ''}
                  </Text>
                </TouchableOpacity>
                {nowPlaying ? (
                  <View
                    style={[
                      styles.playerSourceBadge,
                      { backgroundColor: SOURCE_COLORS[nowPlaying.source] || '#999' },
                    ]}
                  >
                    <Text style={styles.playerSourceText}>
                      {SOURCE_NAMES[nowPlaying.source] || nowPlaying.source}
                    </Text>
                  </View>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={() => {
                  if (nowPlaying) {
                    Clipboard.setString(`${nowPlaying.name} - ${nowPlaying.singer}`)
                    toast(t('xiaomusic_copied'))
                  }
                }}
                activeOpacity={0.6}
              >
                <Text style={styles.playerSinger} numberOfLines={1}>
                  {nowPlaying ? nowPlaying.singer : ''}
                </Text>
              </TouchableOpacity>
              <View style={styles.playerMetaRow}>
                {isDirectSong ? (
                  <Text style={styles.playerDirectBadge}>{t('xiaomusic_playing_now')}</Text>
                ) : null}
                <Text style={styles.playerListName} numberOfLines={1}>
                  {hasPlaylist ? playlistName : ''}
                </Text>
                <Text style={styles.playerTrackNum}>
                  {hasPlaylist
                    ? t('xiaomusic_track_num', { cur: trackIndex + 1, total: trackTotal })
                    : ''}
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.progressRow}>
            <Text style={styles.progressTime}>
              {formatPlayTime(seekPreview ?? playbackProgress.position)}
            </Text>
            <View style={styles.progressSlider}>
              <Slider
                value={seekPreview ?? playbackProgress.position}
                minimumValue={0}
                maximumValue={Math.max(1, playbackProgress.duration)}
                step={1}
                onSlidingStart={() => setSeekPreview(playbackProgress.position)}
                onValueChange={setSeekPreview}
                onSlidingComplete={(value) => void handleSeekComplete(value)}
              />
            </View>
            <Text style={styles.progressTime}>{formatPlayTime(playbackProgress.duration)}</Text>
          </View>
          <View style={styles.playerControlRow}>
            <TouchableOpacity
              style={styles.playerCtrlBtn}
              onPress={handleCycleMode}
              activeOpacity={0.5}
            >
              <Icon
                name={
                  playMode === 'singleLoop'
                    ? 'single-loop'
                    : playMode === 'random'
                      ? 'list-random'
                      : 'list-loop'
                }
                color={theme['c-button-font']}
                size={22}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playerCtrlBtn}
              onPress={handlePrev}
              disabled={busy || !hasPlaylist}
              activeOpacity={0.5}
            >
              <Icon name="prevMusic" color={theme['c-button-font']} size={24} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playerCtrlBtn}
              onPress={handleTogglePlay}
              disabled={busy}
              activeOpacity={0.5}
            >
              <Icon name={isPlaying ? 'pause' : 'play'} color={theme['c-button-font']} size={24} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playerCtrlBtn}
              onPress={handleNext}
              disabled={busy || !hasPlaylist}
              activeOpacity={0.5}
            >
              <Icon name="nextMusic" color={theme['c-button-font']} size={24} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playerCtrlBtn}
              onPress={handleAddToPlaylist}
              activeOpacity={0.5}
            >
              <Icon name="add-music" color={theme['c-button-font']} size={24} />
            </TouchableOpacity>
          </View>
          <View style={styles.volumeRow}>
            <TouchableOpacity
              onPress={() => handleVolume(-1)}
              style={styles.volBtn}
              activeOpacity={0.5}
            >
              <Text style={styles.volBtnText}>−</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Slider
                value={volume}
                minimumValue={0}
                maximumValue={100}
                step={1}
                onValueChange={handleVolumeSlider}
              />
            </View>
            <TouchableOpacity
              onPress={() => handleVolume(1)}
              style={styles.volBtn}
              activeOpacity={0.5}
            >
              <Text style={styles.volBtnText}>+</Text>
            </TouchableOpacity>
            <Text style={styles.volStatus}>{volume}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.section, { flex: 1 }]}>
        <View
          style={[
            styles.songListCard,
            { flex: 1, backgroundColor: `rgba(${cardBgRgb},${cardBgOpacity / 100})` },
          ]}
        >
          <View style={styles.songListHeader}>
            <Text style={styles.songListTitle} numberOfLines={1}>
              {hasPlaylist ? playlistName || t('xiaomusic_playlist') : t('xiaomusic_playlist')}
            </Text>
            <View style={styles.songListActions}>
              <TouchableOpacity
                onPress={scrollToCurrent}
                style={styles.songListLocateBtn}
                activeOpacity={0.5}
              >
                <SvgIcon name="locate" size={16} color={theme['c-button-font']} />
              </TouchableOpacity>
              <Text style={styles.songListCount}>
                {t('xiaomusic_songs_count', { n: trackTotal })}
              </Text>
            </View>
          </View>
          {hasPlaylist && playlistSongs.length > 0 ? (
            <FlatList
              ref={flatListRef}
              style={styles.songList}
              contentContainerStyle={[styles.songListContent, { paddingBottom: bottomSafePadding }]}
              data={playlistSongs}
              keyExtractor={(_, idx) => String(idx)}
              renderItem={renderSongItem}
              getItemLayout={(_, index) => ({
                length: SONG_ITEM_HEIGHT,
                offset: SONG_ITEM_HEIGHT * index,
                index,
              })}
              initialNumToRender={15}
              scrollEventThrottle={1000}
            />
          ) : (
            <Text style={styles.songListEmpty}>{t('xiaomusic_no_song')}</Text>
          )}
        </View>
      </View>

      <View style={{ height: s(40) }} />
      <MusicAddModal ref={musicAddModalRef} />
    </View>
  )

  return (
    <View style={styles.container}>
      {pillTabs ? (
        <View style={pillStyles.row}>
          <View
            style={[pillStyles.pill, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
          >
            {(
              [
                { key: 'list', label: t('xiaomusic_tab_list') },
                { key: 'config', label: t('xiaomusic_tab_config') },
              ] as const
            ).map((item) => (
              <TouchableOpacity
                key={item.key}
                style={pillStyles.item}
                activeOpacity={0.75}
                onPress={() => setActiveTab(item.key)}
              >
                <View
                  style={[
                    pillStyles.itemPill,
                    {
                      // ⚠️ 未选中必须显式 transparent：RN Android 动态首设背景会重建无圆角 drawable
                      backgroundColor:
                        activeTab === item.key ? theme['c-content-background'] : 'transparent',
                    },
                  ]}
                >
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={activeTab === item.key ? theme['c-font'] : theme['c-font-label']}
                  >
                    {item.label}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : (
        <View style={[styles.tabs, { borderBottomColor: theme['c-border-background'] }]}>
          <TouchableOpacity style={styles.tab} onPress={() => setActiveTab('list')}>
            <Text
              style={[
                styles.tabText,
                {
                  borderBottomColor:
                    activeTab === 'list' ? theme['c-primary-font-active'] : 'transparent',
                },
              ]}
              color={activeTab === 'list' ? theme['c-primary-font'] : theme['c-font']}
            >
              {t('xiaomusic_tab_list')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.tab} onPress={() => setActiveTab('config')}>
            <Text
              style={[
                styles.tabText,
                {
                  borderBottomColor:
                    activeTab === 'config' ? theme['c-primary-font-active'] : 'transparent',
                },
              ]}
              color={activeTab === 'config' ? theme['c-primary-font'] : theme['c-font']}
            >
              {t('xiaomusic_tab_config')}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      {activeTab === 'list' ? renderList() : renderConfig()}
    </View>
  )
})

export default XiaoaiSpeakerView

// 嵌套胶囊 Tab 样式（仅 pillTabs 模式使用）：与榜单平台胶囊同规格，显式高度防 Yoga 塌陷；
// 独立 StyleSheet（不走整页等比缩放，保证与其它胶囊页逐像素同规格）。
// 胶囊内容自适应宽度、整行居中（Tab 少时不拉伸满宽）
const pillStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 20,
    padding: 3,
  },
  item: {
    height: 32,
  },
  // 左右内边距必须在高亮层内部：高亮层宽=文字+左右 padding，才是两端半圆的胶囊；
  // 若 padding 在外层，高亮层宽只剩文字宽（约等于高度），17 圆角会渲染成圆球
  itemPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    paddingHorizontal: 18,
  },
})

// 大屏（k>1）整页等比：样式表中所有静态 dp 值（尺寸/间距/字号/圆角）同乘 k，
// 使页面与手机布局逐像素成比例。排除项：
// - playerCover 的宽高走 scaleSizeH 曲线（已随设备自适应），再乘 k 会二次放大；
// - ≤1.5 的数值（发丝线、0.5 边框、1px 微调）不缩，避免归零。
// k=1（手机）原样返回，逐像素不变。
// playerK：播放器卡片样式组的独立系数（比 k 更小的二次阻尼），
// 适用于 PLAYER_CARD_KEYS 列出的样式键，用户反馈卡片单独过大。
const SCALE_EXCLUDE_PROPS: Record<string, string[]> = {
  playerCover: ['width', 'height'],
}
const PLAYER_CARD_KEYS = new Set([
  'progressRow',
  'progressTime',
  'playerCard',
  'playerCardRow',
  'playerCoverEmpty',
  'playerInfo',
  'playerTitleRow',
  'playerTitle',
  'playerSinger',
  'playerMetaRow',
  'playerSourceBadge',
  'playerSourceText',
  'playerListName',
  'playerTrackNum',
  'playerDirectBadge',
  'playerControlRow',
  'playerCtrlBtn',
  'volumeRow',
  'volBtn',
  'volBtnText',
  'volStatus',
])
function createScaledStyles(k: number, playerK: number): typeof styles {
  if (k <= 1) return styles
  const source = styles as unknown as Record<string, Record<string, unknown>>
  const out: Record<string, Record<string, unknown>> = {}
  for (const key of Object.keys(source)) {
    const exclude = SCALE_EXCLUDE_PROPS[key]
    const scale = PLAYER_CARD_KEYS.has(key) ? playerK : k
    const dst: Record<string, unknown> = {}
    for (const [prop, value] of Object.entries(source[key])) {
      if (
        (exclude && exclude.includes(prop)) ||
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value <= 1.5
      ) {
        dst[prop] = value
        continue
      }
      dst[prop] = Math.round(value * scale)
    }
    out[key] = dst
  }
  return out as unknown as typeof styles
}

const styles = createStyle({
  container: { flex: 1 },
  scrollContent: { flex: 1 },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  tab: {
    paddingRight: 18,
  },
  tabText: {
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
  section: { paddingVertical: 10 },
  configCards: {
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  configCardsNoTopPadding: {
    paddingHorizontal: 12,
  },
  configCard: {
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  cardSubTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 4,
  },
  cardDescription: {
    fontSize: 12,
    color: '#888',
    marginBottom: 12,
  },
  cardInput: {
    marginBottom: 12,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  platformCards: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  platformCard: {
    minHeight: 48,
    width: '31%',
    flexGrow: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  platformCardText: {
    fontSize: 13,
  },
  sectionTitle: {
    paddingHorizontal: 25,
    marginTop: 10,
    marginBottom: 8,
    fontSize: 14,
  },
  platformRow: {
    paddingHorizontal: 25,
    marginBottom: 12,
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  platformBtn: {
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#ccc',
  },
  platformBtnText: {
    fontSize: 13,
  },
  cookieInputWrap: {
    paddingHorizontal: 25,
    marginBottom: 12,
  },
  inputLabel: {
    marginBottom: 4,
    fontSize: 14,
  },
  bufferRow: {
    paddingHorizontal: 25,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bufferInput: {
    width: 60,
    borderBottomWidth: 1,
    paddingVertical: 4,
    fontSize: 14,
    textAlign: 'center',
  },
  cardOpacityRow: {
    paddingHorizontal: 25,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardOpacitySlider: {
    flex: 1,
  },
  bufferHint: {
    paddingHorizontal: 25,
    marginTop: 4,
    marginBottom: 6,
    fontSize: 12,
    color: '#888',
    lineHeight: 16,
  },
  didRow: {
    paddingHorizontal: 25,
    marginBottom: 10,
  },
  btnRow: {
    paddingHorizontal: 25,
    marginTop: 0,
    flexDirection: 'row',
    gap: 12,
  },
  status: {
    paddingHorizontal: 25,
    marginTop: 10,
    fontSize: 14,
    color: '#555',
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
    color: '#ccc',
    fontFamily: 'monospace',
  },
  logEntryUrl: {
    fontSize: 10,
    color: '#5dade2',
    lineHeight: 14,
  },

  // Chat / 文字指令输入
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  progressSlider: {
    flex: 1,
  },
  progressTime: {
    width: 44,
    textAlign: 'center',
    fontSize: 11,
  },
  chatSection: {
    paddingHorizontal: 25,
    paddingTop: 8,
    paddingBottom: 4,
  },
  chatInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  sendBtn: {
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  sendBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },

  // 常驻运行日志
  logViewerFixed: {
    marginTop: 8,
    height: 260,
    backgroundColor: '#1a1a2e',
    borderRadius: 10,
    overflow: 'hidden',
  },
  logViewerFixedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  logViewerFixedTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#e0e0e0',
  },
  logViewerFixedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logViewerFixedClear: {
    fontSize: 12,
    color: '#4A90D9',
  },
  logViewerFixedScroll: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    flex: 1,
  },
  logViewerFixedEmpty: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    paddingVertical: 30,
  },

  // Player Card
  playerCard: {
    marginHorizontal: 25,
    borderRadius: 16,
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 14,
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
  noSong: { fontSize: 14, color: '#999', textAlign: 'center', paddingVertical: 40 },
  playerCoverEmpty: {
    backgroundColor: '#e0e0e0',
    opacity: 0.3,
  },
  playerCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playerCover: {
    width: scaleSizeH(64),
    height: scaleSizeH(64),
    borderRadius: 4,
  },
  playerInfo: {
    flex: 1,
    flexDirection: 'column',
    paddingLeft: 12,
  },
  playerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerTitle: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  playerSinger: {
    fontSize: 13,
    marginTop: 2,
  },
  playerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 8,
  },
  playerSourceBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  playerSourceText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  playerListName: { fontSize: 12, maxWidth: 120 },
  playerTrackNum: { fontSize: 12 },
  playerDirectBadge: { fontSize: 12, color: '#f44', fontWeight: '600', marginRight: 4 },
  playerControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    marginTop: 10,
  },
  playerCtrlBtn: {
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    paddingHorizontal: 4,
    gap: 4,
  },
  volBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  volBtnText: {
    fontSize: 18,
    fontWeight: '600',
  },
  volStatus: {
    fontSize: 13,
    minWidth: 24,
    textAlign: 'right',
  },

  // Song list card
  songListCard: {
    marginHorizontal: 25,
    borderRadius: 16,
    overflow: 'hidden',
    flex: 1,
  },
  songListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
  },
  songListTitle: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
    marginRight: 8,
  },
  songListActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  songListLocateBtn: {
    width: 28,
    height: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  songListCount: {
    fontSize: 12,
    marginLeft: 4,
  },
  songList: {
    flex: 1,
  },
  songListContent: {
    paddingHorizontal: 14,
  },
  songListEmpty: {
    textAlign: 'center',
    paddingVertical: 40,
    fontSize: 14,
    color: '#999',
  },
  songRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    borderBottomWidth: 0.5,
  },
  songIndex: {
    width: 36,
    alignItems: 'center',
  },
  songIndexText: {
    fontSize: 12,
    color: '#888',
  },
  songIndexActive: {
    color: '#000',
    fontWeight: '700',
    fontSize: 14,
  },
  songInfo: {
    flex: 1,
    marginRight: 8,
  },
  songName: {
    fontSize: 14,
  },
  songNameActive: {
    fontWeight: '600',
  },
  songSinger: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  songDuration: {
    marginLeft: 8,
    marginRight: 8,
    minWidth: 38,
    textAlign: 'right',
    fontSize: 12,
    color: '#999',
  },
  sourceBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 3,
  },
  sourceBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
  },
})
