import { memo, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react'
import {
  View,
  Text,
  Switch,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  ScrollView,
  Animated,
} from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { pop } from '@/navigation'
import commonState from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import StatusBar from '@/components/common/StatusBar'
import { getLogFilter, setLogFilter } from '@/utils/debugLog'
import { saveLocalAnnouncementId, getLocalAnnouncementId } from '@/utils/data'
import { updateSetting, setComponentId, removeComponentId } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { recheckAllQualities } from '@/screens/Home/Views/LocalMusic/store'
import wyApi from '@/utils/musicSdk/wy/user'
import { refreshQQCredential } from '@/utils/musicSdk/tx/login'
import { getPlayStatsList, flushPlayStats } from '@/core/player/playStatsStore'
import { COMPONENT_IDS } from '@/config/constant'
import announcementActions from '@/store/announcement/action'
import { recheckAnnouncement } from '@/core/announcement'
import { checkUpdate } from '@/core/version'
import { useVersionInfo } from '@/store/version/hook'
import { getRealAndroidApi, getFakeAndroidApi, setFakeAndroidApi } from '@/utils/androidVersion'
import { SvgIcon } from '@/components/common/SvgIcon'
import { Icon } from '@/components/common/Icon'
import { getWebPlayerLogs, clearWebPlayerLogs, subscribeWebPlayerLogs, copyWebPlayerLogs, formatWebPlayerLogs } from '@/utils/webPlayerLog'

const STORAGE_KEY = 'debug_panel_log_filters'
const STORAGE_KEY_VERSION = 'debug_custom_version'
const STORAGE_KEY_ANNOUNCEMENT_ID = 'debug_custom_announcement_id'
const STORAGE_KEY_PLAYER_DEBUG = 'debug_player_mode'

type DebugCacheMode = 'none' | 'force-expire' | 'force-valid'
const CACHE_MODES: { key: DebugCacheMode; label: string; desc: string }[] = [
  { key: 'force-expire', label: '强制过期', desc: '验证修复：探活判失效→清缓存→同源重取' },
  { key: 'force-valid', label: '模拟假200', desc: '复现bug：探活判有效→过期URL进播放→可能切平台' },
]

type DebugSectionProps = {
  title: string
  description: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
  theme: LX.ActiveTheme
  landscape?: boolean
}

const DebugSection = memo(
  ({ title, description, expanded, onToggle, children, theme, landscape }: DebugSectionProps) => {
    const rotateAnimRef = useRef(new Animated.Value(expanded ? 0 : 1))
    const rotateInterpolate = useMemo(
      () =>
        rotateAnimRef.current.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '180deg'],
        }),
      []
    )

    useEffect(() => {
      Animated.spring(rotateAnimRef.current, {
        toValue: expanded ? 0 : 1,
        useNativeDriver: true,
        friction: 7,
        tension: 40,
      }).start()
    }, [expanded])

    return (
      <View
        style={[
          styles.sectionCard,
          landscape ? styles.landscapeCard : undefined,
          { backgroundColor: theme['c-content-background'] },
        ]}
      >
        <TouchableOpacity
          style={styles.sectionHeader}
          onPress={onToggle}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
        >
          <View style={styles.sectionHeaderText}>
            <Text style={[styles.sectionTitle, { color: theme['c-font'] }]}>{title}</Text>
            <Text style={[styles.sectionDescription, { color: theme['c-font-label'] }]}>
              {description}
            </Text>
          </View>
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon name="collapse" color={theme['c-font-label']} size={18} />
          </Animated.View>
        </TouchableOpacity>
        {expanded ? <View style={styles.sectionBody}>{children}</View> : null}
      </View>
    )
  }
)

const DebugCacheModeSection = memo(({ theme }: { theme: LX.ActiveTheme }) => {
  const debugCacheMode = useSettingValue('player.debugCacheMode') as DebugCacheMode
  const debugInjectFakeUrl = useSettingValue('player.debugInjectFakeUrl') as boolean

  const setMode = useCallback((mode: DebugCacheMode) => {
    updateSetting({ 'player.debugCacheMode': mode })
  }, [])

  const setInjectFake = useCallback((value: boolean) => {
    updateSetting({ 'player.debugInjectFakeUrl': value })
  }, [])

  return (
    <View style={styles.subSection}>
      <Text style={[styles.subSectionTitle, { color: theme['c-font-label'] }]}>缓存探活策略</Text>
      <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
        当前:{' '}
        {debugCacheMode === 'none'
          ? '正常'
          : (CACHE_MODES.find((m) => m.key === debugCacheMode)?.label ?? '正常')}
      </Text>
      {CACHE_MODES.map((m) => (
        <View key={m.key} style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
          <View style={styles.toggleInfo}>
            <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>{m.label}</Text>
            <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
              {m.desc}
            </Text>
          </View>
          <Switch
            value={debugCacheMode === m.key}
            onValueChange={(value) => setMode(value ? m.key : 'none')}
            trackColor={{ false: '#767577', true: theme['c-primary'] }}
            thumbColor={debugCacheMode === m.key ? '#fff' : '#f4f3f4'}
          />
        </View>
      ))}
      <View style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
        <View style={styles.toggleInfo}>
          <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>注入假URL</Text>
          <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
            将缓存URL替换为假地址，模拟过期。配合"模拟假200"可完整复现bug
          </Text>
        </View>
        <Switch
          value={debugInjectFakeUrl}
          onValueChange={setInjectFake}
          trackColor={{ false: '#767577', true: theme['c-primary'] }}
          thumbColor={debugInjectFakeUrl ? '#fff' : '#f4f3f4'}
        />
      </View>
    </View>
  )
})
interface LogToggle {
  key: string
  label: string
  description: string
}

const LOG_TOGGLES: LogToggle[] = [
  { key: 'announcement', label: '公告日志', description: '控制控制台中 [Announcement] 日志输出' },
  { key: 'source_test', label: '源测试日志', description: '控制 [源测试] 日志总开关' },
  {
    key: 'source_test_detail',
    label: '音源日志详情',
    description: '开启后输出详细日志；关闭时隐藏 URL，仅保留关键结果',
  },
  {
    key: 'player_quality',
    label: '播放器实际音质展示日志',
    description: '控制 [播放策略][音质验证] 等日志输出',
  },
  { key: 'local_quality', label: '本地音质识别日志', description: '控制 [本地音质] 日志输出' },
  { key: 'play_stats', label: '听歌统计日志', description: '控制 [听歌统计] 日志输出' },
  { key: 'playlist_load', label: '歌单加载日志', description: '控制 [歌单加载] 日志输出' },
]

const loadToggles = async (): Promise<Record<string, boolean>> => {
  const defaults = LOG_TOGGLES.reduce<Record<string, boolean>>((values, item) => {
    values[item.key] = item.key !== 'source_test_detail'
    return values
  }, {})
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) return { ...defaults, ...JSON.parse(saved) }
  } catch {}
  return defaults
}

const DebugPanel = memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const versionInfo = useVersionInfo()
  const [loaded, setLoaded] = useState(false)
  const [customVersion, setCustomVersion] = useState('')
  const [customAnnouncementId, setCustomAnnouncementId] = useState('')
  const [currentLocalId, setCurrentLocalId] = useState<string | null>(null)
  const [playerDebugEnabled, setPlayerDebugEnabled] = useState(false)
  const [fakeApi, setFakeApi] = useState('')
  const [realApi, setRealApi] = useState(0)
  const [qualityRecheckState, setQualityRecheckState] = useState<'idle' | 'running' | 'done'>(
    'idle'
  )
  const [qualityRecheckMsg, setQualityRecheckMsg] = useState('')
  const [ckRefreshState, setCkRefreshState] = useState<'idle' | 'running'>('idle')
  const [ckRefreshMsg, setCkRefreshMsg] = useState('')
  const debugLyricOverlay = useSettingValue('player.debugLyricOverlay') as boolean
  const isEnableSoundSetting = useSettingValue('player.isEnableSoundSetting') as boolean
  const isQishuiEnabled = useSettingValue('debug.enableQishui') as boolean
  const showRelaySetting = useSettingValue('debug.showRelaySetting') as boolean
  const showPlaybackIdentity = useSettingValue('debug.showPlaybackIdentity') as boolean
  const showBgAdvanced = useSettingValue('debug.showBgAdvanced') as boolean
  const showCkRefresh = useSettingValue('debug.showCkRefresh') as boolean
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  const { width, height } = useWindowSize()
  const isLandscape = width > height
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    runtime: true,
    webplayer: false,
  })
  const toggleSection = useCallback((id: string) => {
    setExpandedSections((current) => ({ ...current, [id]: !current[id] }))
  }, [])

  const [webLogs, setWebLogs] = useState('')
  const [webLogsDirty, setWebLogsDirty] = useState(false)
  useEffect(() => {
    const refresh = () => setWebLogs(formatWebPlayerLogs())
    refresh()
    const unsub = subscribeWebPlayerLogs(() => setWebLogsDirty(true))
    const timer = setInterval(() => {
      setWebLogsDirty((d) => {
        if (d) { refresh(); return false }
        return d
      })
    }, 500)
    return () => { unsub(); clearInterval(timer) }
  }, [])
  const handleCopyWebLogs = useCallback(async () => {
    const ok = await copyWebPlayerLogs()
    Alert.alert(ok ? '已复制' : '复制失败', ok ? 'Web 播放器日志已复制到剪贴板' : '剪贴板不可用')
  }, [])

  useEffect(() => {
    setComponentId(COMPONENT_IDS.DEBUG_PANEL, componentId)
    Promise.all([
      loadToggles(),
      AsyncStorage.getItem(STORAGE_KEY_VERSION),
      AsyncStorage.getItem(STORAGE_KEY_ANNOUNCEMENT_ID),
      getLocalAnnouncementId(),
      AsyncStorage.getItem(STORAGE_KEY_PLAYER_DEBUG),
    ]).then(([savedToggles, savedVersion, savedAnnouncementId, localId, playerDebug]) => {
      setToggles(savedToggles)
      setCustomVersion(savedVersion || '')
      setCustomAnnouncementId(savedAnnouncementId || '')
      setCurrentLocalId(localId)
      setPlayerDebugEnabled(playerDebug === 'true')
      setRealApi(getRealAndroidApi())
      getFakeAndroidApi().then((value) => setFakeApi(value == null ? '' : String(value)))
      setLoaded(true)
    })
    return () => {
      removeComponentId(componentId)
    }
  }, [componentId])

  const back = () => {
    void pop(componentId)
  }
  const handleToggle = (key: string, value: boolean) => {
    setToggles((current) => ({ ...current, [key]: value }))
    void setLogFilter(key, value)
  }

  const handleSaveVersion = useCallback(async () => {
    if (customVersion.trim()) {
      await AsyncStorage.setItem(STORAGE_KEY_VERSION, customVersion.trim())
      Alert.alert('已保存', `自定义版本号: ${customVersion.trim()}\n重启 App 后生效`)
    } else {
      await AsyncStorage.removeItem(STORAGE_KEY_VERSION)
      Alert.alert('已清除', '自定义版本号已清除，重启 App 后恢复默认')
    }
  }, [customVersion])

  const handleRecheckVersion = useCallback(async () => {
    await checkUpdate(false)
  }, [])

  const handleSaveAnnouncementId = useCallback(async () => {
    const id = customAnnouncementId.trim()
    if (id) {
      await AsyncStorage.setItem(STORAGE_KEY_ANNOUNCEMENT_ID, id)
      saveLocalAnnouncementId(id)
      announcementActions.setLocalAnnouncementId(id)
      setCurrentLocalId(id)
      Alert.alert('已保存', `本地公告 ID: ${id}\n现在可以重新检查公告`)
    } else {
      await AsyncStorage.removeItem(STORAGE_KEY_ANNOUNCEMENT_ID)
      saveLocalAnnouncementId(null)
      announcementActions.setLocalAnnouncementId(null)
      setCurrentLocalId(null)
      Alert.alert('已清除', '本地公告 ID 已清除')
    }
  }, [customAnnouncementId])

  const handleRecheckAnnouncement = useCallback(async () => {
    await recheckAnnouncement()
    const id = await getLocalAnnouncementId()
    setCurrentLocalId(id)
  }, [])

  const handlePlayerDebugToggle = useCallback(async (value: boolean) => {
    setPlayerDebugEnabled(value)
    if (value) {
      await AsyncStorage.setItem(STORAGE_KEY_PLAYER_DEBUG, 'true')
    } else {
      await AsyncStorage.removeItem(STORAGE_KEY_PLAYER_DEBUG)
    }
  }, [])

  const handleSaveFakeApi = useCallback(async () => {
    const trimmed = fakeApi.trim()
    if (trimmed === '') {
      await setFakeAndroidApi(null)
      Alert.alert('已清除', '安卓版本伪装已清除，重启后恢复真实版本')
      return
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n) || n < 1) {
      Alert.alert('输入无效', '请输入正整数 API level，例如 28 = Android 9')
      return
    }
    await setFakeAndroidApi(n)
    Alert.alert('已保存', `伪装 Android API level: ${n}\n重启 App 后生效`)
  }, [fakeApi])

  const handleCkRefresh = useCallback(async () => {
    if (ckRefreshState === 'running') return
    setCkRefreshState('running')
    setCkRefreshMsg('')
    try {
      const messages: string[] = []
      if (wyCookie) {
        const result = await wyApi.refreshLoginToken(wyCookie, true)
        messages.push(result.skipped ? '网易:跳过' : result.success ? '网易:成功' : '网易:失败')
      }
      if (txCookie) {
        const result = await refreshQQCredential(txCookie, true)
        let txMsg = 'QQ:失败'
        if (result.skipped) {
          txMsg =
            result.reason === 'not musickey credential'
              ? 'QQ:网页CK无续杯通道'
              : result.reason?.startsWith('no refresh_key')
                ? 'QQ:缺refresh_key需重新登录'
                : 'QQ:跳过'
        } else if (result.success) {
          txMsg = result.rotated ? 'QQ:成功(票据已更新)' : 'QQ:成功'
        }
        messages.push(txMsg)
      }
      setCkRefreshMsg(messages.length ? messages.join('  ') : '未登录任何平台')
    } catch (error) {
      setCkRefreshMsg(`异常：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setCkRefreshState('idle')
    }
  }, [ckRefreshState, wyCookie, txCookie])

  const handleRecheckAllQualities = useCallback(async () => {
    if (qualityRecheckState === 'running') return
    setQualityRecheckState('running')
    setQualityRecheckMsg('正在重检…（详细日志见控制台 [本地音质]）')
    try {
      const updated = await recheckAllQualities()
      setQualityRecheckMsg(`重检完成：${updated} 首有变化（结果已持久化）`)
    } catch (e: any) {
      setQualityRecheckMsg(`重检异常：${e?.message ?? e}`)
    } finally {
      setQualityRecheckState('idle')
    }
  }, [qualityRecheckState])

  const handleDumpStats = useCallback(async () => {
    const list = getPlayStatsList()
    const byMode: Record<string, number> = {}
    const bySource: Record<string, number> = {}
    for (const i of list) {
      const m = i.mode || 'unknown'
      byMode[m] = (byMode[m] || 0) + 1
      bySource[i.source] = (bySource[i.source] || 0) + 1
    }
    console.log('[听歌统计] 摘要:', JSON.stringify({ total: list.length, byMode, bySource }))
    await flushPlayStats()
  }, [])

  if (!loaded) return null

  return (
    <View style={[styles.container, { backgroundColor: theme['c-background'] }]}>
      <StatusBar />
      <View
        style={[
          styles.header,
          {
            paddingTop: statusBarHeight + scaleSizeH(8),
            backgroundColor: theme['c-primary-background'],
          },
        ]}
      >
        <Icon name="chevron-left" color={theme['c-font']} size={24} onPress={back} />
        <Text style={[styles.headerTitle, { color: theme['c-font'] }]}>调试面板</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        <View style={isLandscape ? styles.grid : undefined}>
          <DebugSection
            title="运行环境"
            description="版本、公告与 Android 兼容性验证"
            expanded={!!expandedSections.runtime}
            onToggle={() => toggleSection('runtime')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              自定义版本号（重启后生效）
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[
                  styles.input,
                  {
                    color: theme['c-font'],
                    backgroundColor: theme['c-background'],
                    borderColor: theme['c-divider'],
                  },
                ]}
                value={customVersion}
                onChangeText={setCustomVersion}
                placeholder="例如: 25.01.01"
                placeholderTextColor={theme['c-font-label']}
              />
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]}
                onPress={handleSaveVersion}
              >
                <Text style={styles.saveBtnText}>保存</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleRecheckVersion}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                重新检测版本
              </Text>
            </TouchableOpacity>

            <Text
              style={[styles.inputLabel, styles.fieldSpacing, { color: theme['c-font-label'] }]}
            >
              当前本地公告 ID：{currentLocalId || '无'}
            </Text>
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              自定义本地公告 ID（用于触发公告弹窗）
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[
                  styles.input,
                  {
                    color: theme['c-font'],
                    backgroundColor: theme['c-background'],
                    borderColor: theme['c-divider'],
                  },
                ]}
                value={customAnnouncementId}
                onChangeText={setCustomAnnouncementId}
                placeholder="输入 ID 后点保存"
                placeholderTextColor={theme['c-font-label']}
              />
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]}
                onPress={handleSaveAnnouncementId}
              >
                <Text style={styles.saveBtnText}>保存</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleRecheckAnnouncement}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                重新检查公告
              </Text>
            </TouchableOpacity>

            <Text
              style={[styles.inputLabel, styles.fieldSpacing, { color: theme['c-font-label'] }]}
            >
              真实 API level：{realApi}（
              {realApi >= 29 ? `Android ${realApi - 19}` : 'Android < 10'}）
            </Text>
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              伪装 API level（留空清除，重启后生效）。29=Android 10，28=Android 9
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[
                  styles.input,
                  {
                    color: theme['c-font'],
                    backgroundColor: theme['c-background'],
                    borderColor: theme['c-divider'],
                  },
                ]}
                value={fakeApi}
                onChangeText={setFakeApi}
                placeholder="例如: 28"
                placeholderTextColor={theme['c-font-label']}
                keyboardType="numeric"
              />
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]}
                onPress={handleSaveFakeApi}
              >
                <Text style={styles.saveBtnText}>保存</Text>
              </TouchableOpacity>
            </View>
          </DebugSection>

          <DebugSection
            title="播放器与缓存"
            description="播放器入口、缓存探活与故障复现"
            expanded={!!expandedSections.player}
            onToggle={() => toggleSection('player')}
            theme={theme}
            landscape={isLandscape}
          >
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>
                  播放器 Debug 模式
                </Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放器三点菜单中显示 Debug 模式按钮，可直接输入 URL 播放
                </Text>
              </View>
              <Switch
                value={playerDebugEnabled}
                onValueChange={handlePlayerDebugToggle}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={playerDebugEnabled ? '#fff' : '#f4f3f4'}
              />
            </View>
            <DebugCacheModeSection theme={theme} />
          </DebugSection>

          <DebugSection
            title="实验功能"
            description="歌词可视化、音频设置与手势实验项"
            expanded={!!expandedSections.experimental}
            onToggle={() => toggleSection('experimental')}
            theme={theme}
            landscape={isLandscape}
          >
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>逐字歌词调试</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  显示文字宽度与已播遮罩调试色块
                </Text>
              </View>
              <Switch
                value={!!debugLyricOverlay}
                onValueChange={(v) => updateSetting({ 'player.debugLyricOverlay': v })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={debugLyricOverlay ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>汽水平台</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  关闭后隐藏并阻断汽水搜索、歌单导入、转播、播放与歌词
                </Text>
              </View>
              <Switch
                value={isQishuiEnabled !== false}
                onValueChange={(value) => updateSetting({ 'debug.enableQishui': value })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={isQishuiEnabled !== false ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>显示转播设置</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  控制转播设置区域的显示
                </Text>
              </View>
              <Switch
                value={showRelaySetting !== false}
                onValueChange={(value) => updateSetting({ 'debug.showRelaySetting': value })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={showRelaySetting !== false ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>播放标识</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在歌曲「更多」菜单显示「播放标识」入口，点击展示并复制各平台原生歌曲 ID
                </Text>
              </View>
              <Switch
                value={showPlaybackIdentity !== false}
                onValueChange={(value) => updateSetting({ 'debug.showPlaybackIdentity': value })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={showPlaybackIdentity !== false ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>打开均衡器</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  控制均衡器与音效入口的显示
                </Text>
              </View>
              <Switch
                value={!!isEnableSoundSetting}
                onValueChange={(v) => updateSetting({ 'player.isEnableSoundSetting': v })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={isEnableSoundSetting ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>背景高级设置</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放详情页「设置 → 背景风格」里展开「背景蒙版」与「参数调试」。默认关闭
                </Text>
              </View>
              <Switch
                value={!!showBgAdvanced}
                onValueChange={(value) => updateSetting({ 'debug.showBgAdvanced': value })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={showBgAdvanced ? '#fff' : '#f4f3f4'}
              />
            </View>
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>实验模式</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  开启后显示 CK 续杯手动触发按钮。自动续杯在启动时静默进行，无需手动操作
                </Text>
              </View>
              <Switch
                value={!!showCkRefresh}
                onValueChange={(value) => updateSetting({ 'debug.showCkRefresh': value })}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={showCkRefresh ? '#fff' : '#f4f3f4'}
              />
            </View>
            {showCkRefresh ? (
              <>
                <TouchableOpacity
                  style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
                  onPress={handleCkRefresh}
                  disabled={ckRefreshState === 'running'}
                >
                  <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                    {ckRefreshState === 'running' ? '续杯中…' : '手动 CK 续杯（网易+QQ）'}
                  </Text>
                </TouchableOpacity>
                {ckRefreshMsg ? (
                  <Text
                    style={[
                      styles.inputLabel,
                      { color: theme['c-font-label'], marginTop: scaleSizeH(8) },
                    ]}
                  >
                    {ckRefreshMsg}
                  </Text>
                ) : null}
              </>
            ) : null}
          </DebugSection>

          <DebugSection
            title="媒体诊断"
            description="本地音质识别与重检结果"
            expanded={!!expandedSections.media}
            onToggle={() => toggleSection('media')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              逐首强制重读本地歌曲音质并记录日志，结果会持久化。
            </Text>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleRecheckAllQualities}
              disabled={qualityRecheckState === 'running'}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                {qualityRecheckState === 'running' ? '重检中…' : '手动重检本地音质'}
              </Text>
            </TouchableOpacity>
            {qualityRecheckMsg ? (
              <Text
                style={[
                  styles.inputLabel,
                  { color: theme['c-font-label'], marginTop: scaleSizeH(8) },
                ]}
              >
                {qualityRecheckMsg}
              </Text>
            ) : null}
          </DebugSection>

          <DebugSection
            title="统计诊断"
            description="查看听歌统计分组并强制落盘"
            expanded={!!expandedSections.stats}
            onToggle={() => toggleSection('stats')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              打印播放条数、播放模式和音源分组，确认在线/本地/Web/小爱是否正确计入。
            </Text>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleDumpStats}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                打印听歌统计摘要
              </Text>
            </TouchableOpacity>
          </DebugSection>
          <DebugSection
            title="控制台日志开关"
            description="公告、音源测试、音质、统计与歌单加载日志"
            expanded={!!expandedSections.logs}
            onToggle={() => toggleSection('logs')}
            theme={theme}
            landscape={isLandscape}
          >
            {LOG_TOGGLES.map((item) => (
              <View
                key={item.key}
                style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}
              >
                <View style={styles.toggleInfo}>
                  <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>{item.label}</Text>
                  <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                    {item.description}
                  </Text>
                </View>
                <Switch
                  value={!!toggles[item.key]}
                  onValueChange={(value) => handleToggle(item.key, value)}
                  trackColor={{ false: '#767577', true: theme['c-primary'] }}
                  thumbColor={toggles[item.key] ? '#fff' : '#f4f3f4'}
                />
              </View>
            ))}
          </DebugSection>

          <DebugSection
            title="Web播放器日志"
            description="Web播放器交互 / 播放状态 / 渲染状态（控制台 [Web播放器] 同步可见）"
            expanded={!!expandedSections.webplayer}
            onToggle={() => toggleSection('webplayer')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              实时记录 Web 播放器与软件的交互内容、播放状态（是否出声）与渲染状态（canvas/WebGL 是否可用）。日志同时输出到控制台（手机 logcat 与电脑 Chrome DevTools 均可见）。
            </Text>
            <View style={styles.webLogBtnRow}>
              <TouchableOpacity
                style={[styles.recheckBtn, styles.webLogBtn, { backgroundColor: theme['c-button-background'] }]}
                onPress={handleCopyWebLogs}
              >
                <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>复制全部</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.recheckBtn, styles.webLogBtn, { backgroundColor: theme['c-button-background'] }]}
                onPress={() => { clearWebPlayerLogs(); setWebLogs('') }}
              >
                <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>清空</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={[styles.webLogBox, { backgroundColor: theme['c-content-background'], borderColor: theme['c-font'] }]} nestedScrollEnabled>
              <Text selectable style={[styles.webLogText, { color: theme['c-font'] }]}>
                {webLogs || '（暂无日志，进入 Web 播放器后此处会实时刷新）'}
              </Text>
            </ScrollView>
          </DebugSection>
        </View>
      </ScrollView>
    </View>
  )
})

export default DebugPanel

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(8),
  },
  headerTitle: { fontSize: scaleSizeW(18), fontWeight: 'bold' },
  content: { flex: 1 },
  contentContainer: { padding: scaleSizeW(12), paddingBottom: scaleSizeH(24) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  sectionCard: {
    width: '100%',
    borderRadius: 12,
    marginBottom: scaleSizeH(12),
    overflow: 'hidden',
  },
  landscapeCard: { width: '48.5%' },
  sectionHeader: {
    minHeight: scaleSizeH(64),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionHeaderText: { flex: 1, paddingRight: scaleSizeW(10) },
  sectionTitle: { fontSize: scaleSizeW(15), fontWeight: '600' },
  sectionDescription: {
    fontSize: scaleSizeW(11),
    marginTop: scaleSizeH(3),
    lineHeight: scaleSizeH(16),
  },
  sectionBody: { paddingHorizontal: scaleSizeW(16), paddingBottom: scaleSizeH(14) },
  subSection: { paddingTop: scaleSizeH(8) },
  subSectionTitle: { fontSize: scaleSizeW(12), fontWeight: '600', marginBottom: scaleSizeH(4) },
  fieldSpacing: { marginTop: scaleSizeH(14) },
  toggleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: scaleSizeH(56),
    paddingVertical: scaleSizeH(8),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleInfo: { flex: 1, marginRight: scaleSizeW(12) },
  toggleLabel: { fontSize: scaleSizeW(15), marginBottom: scaleSizeH(2) },
  toggleDescription: { fontSize: scaleSizeW(11), lineHeight: scaleSizeH(16) },
  inputLabel: { fontSize: scaleSizeW(12), lineHeight: scaleSizeH(17), marginBottom: scaleSizeH(4) },
  inputRow: { flexDirection: 'row', alignItems: 'center', marginBottom: scaleSizeH(8) },
  input: {
    flex: 1,
    height: scaleSizeH(40),
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: scaleSizeW(10),
    fontSize: scaleSizeW(14),
    marginRight: scaleSizeW(8),
  },
  saveBtn: {
    minHeight: scaleSizeH(40),
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(16),
    borderRadius: 8,
  },
  saveBtnText: { color: '#fff', fontSize: scaleSizeW(14) },
  recheckBtn: {
    minHeight: scaleSizeH(42),
    paddingVertical: scaleSizeH(10),
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recheckBtnText: { fontSize: scaleSizeW(14), fontWeight: '500' },
  webLogBtnRow: { flexDirection: 'row', justifyContent: 'flex-start', marginBottom: scaleSizeH(8) },
  webLogBtn: { minWidth: scaleSizeW(96), marginRight: scaleSizeW(8), paddingHorizontal: scaleSizeW(12) },
  webLogBox: { maxHeight: scaleSizeH(320), borderRadius: 8, padding: scaleSizeW(8), borderWidth: StyleSheet.hairlineWidth },
  webLogText: { fontSize: scaleSizeW(10), lineHeight: scaleSizeH(14) },
})
