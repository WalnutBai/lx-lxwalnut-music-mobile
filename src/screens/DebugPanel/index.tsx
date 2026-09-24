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

const STORAGE_KEY = 'debug_panel_log_filters'
const STORAGE_KEY_VERSION = 'debug_custom_version'
const STORAGE_KEY_ANNOUNCEMENT_ID = 'debug_custom_announcement_id'
const STORAGE_KEY_PLAYER_DEBUG = 'debug_player_mode'

type DebugCacheMode = 'none' | 'force-expire' | 'force-valid'
const CACHE_MODES: { key: DebugCacheMode; label: string; desc: string }[] = [
  {
    key: 'force-expire',
    label: '强制过期',
    desc: '验证修复路径：探活判定失效后清除缓存，并从同一音源重新获取',
  },
  {
    key: 'force-valid',
    label: '模拟失效响应',
    desc: '复现缺陷路径：探活判定有效，过期地址进入播放链路，触发跨平台切换',
  },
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
      <Text style={[styles.subSectionTitle, { color: theme['c-font-label'] }]}>
        音源缓存探活策略
      </Text>
      <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
        当前策略：{' '}
        {debugCacheMode === 'none'
          ? '标准'
          : (CACHE_MODES.find((m) => m.key === debugCacheMode)?.label ?? '标准')}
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
          <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>注入失效地址</Text>
          <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
            将缓存中的音源地址替换为无效地址以模拟过期，与上一策略配合可完整复现缺陷链路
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
  { key: 'announcement', label: '公告日志', description: '控制公告模块日志输出' },
  { key: 'source_test', label: '音源测试日志', description: '控制音源测试模块日志输出' },
  {
    key: 'source_test_detail',
    label: '音源测试详情',
    description: '输出详细测试数据；关闭时隐藏音源地址，仅保留结果摘要',
  },
  {
    key: 'player_quality',
    label: '播放器音质策略日志',
    description: '控制播放策略与音质验证日志输出',
  },
  { key: 'local_quality', label: '本地音质识别日志', description: '控制本地音质识别模块日志输出' },
  { key: 'play_stats', label: '听歌统计日志', description: '控制听歌统计模块日志输出' },
  { key: 'playlist_load', label: '歌单加载日志', description: '控制歌单加载模块日志输出' },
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
  })
  const toggleSection = useCallback((id: string) => {
    setExpandedSections((current) => ({ ...current, [id]: !current[id] }))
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
      Alert.alert('已保存', `自定义版本号：${customVersion.trim()}\n重启应用后生效`)
    } else {
      await AsyncStorage.removeItem(STORAGE_KEY_VERSION)
      Alert.alert('已清除', '自定义版本号已清除，重启应用后恢复默认值')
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
      Alert.alert('已保存', `本地公告 ID：${id}\n可重新执行公告检查进行验证`)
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
      Alert.alert('已清除', 'API Level 模拟已清除，重启应用后恢复系统真实值')
      return
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n) || n < 1) {
      Alert.alert('输入无效', '请输入有效的正整数 API Level，例如 28')
      return
    }
    await setFakeAndroidApi(n)
    Alert.alert('已保存', `API Level 模拟：${n}\n重启应用后生效`)
  }, [fakeApi])

  const handleCkRefresh = useCallback(async () => {
    if (ckRefreshState === 'running') return
    setCkRefreshState('running')
    setCkRefreshMsg('')
    try {
      const messages: string[] = []
      if (wyCookie) {
        const result = await wyApi.refreshLoginToken(wyCookie, true)
        messages.push(
          result.skipped ? '网易:已跳过' : result.success ? '网易:续期成功' : '网易:续期失败'
        )
      }
      if (txCookie) {
        const result = await refreshQQCredential(txCookie, true)
        let txMsg = 'QQ:续期失败'
        if (result.skipped) {
          txMsg =
            result.reason === 'not musickey credential'
              ? 'QQ:该凭证类型不支持续期'
              : result.reason?.startsWith('no refresh_key')
                ? 'QQ:缺少续期密钥，需重新登录'
                : 'QQ:已跳过'
        } else if (result.success) {
          txMsg = result.rotated ? 'QQ:续期成功，凭证已更新' : 'QQ:续期成功'
        }
        messages.push(txMsg)
      }
      setCkRefreshMsg(messages.length ? messages.join('  ') : '未登录任何平台账号')
    } catch (error) {
      setCkRefreshMsg(`异常：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setCkRefreshState('idle')
    }
  }, [ckRefreshState, wyCookie, txCookie])

  const handleRecheckAllQualities = useCallback(async () => {
    if (qualityRecheckState === 'running') return
    setQualityRecheckState('running')
    setQualityRecheckMsg('重检进行中，详细日志见控制台')
    try {
      const updated = await recheckAllQualities()
      setQualityRecheckMsg(`重检完成：${updated} 首发生变化，结果已持久化`)
    } catch (e: any) {
      setQualityRecheckMsg(`重检失败：${e?.message ?? e}`)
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
            description="版本信息、公告配置与 Android 系统兼容性模拟"
            expanded={!!expandedSections.runtime}
            onToggle={() => toggleSection('runtime')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              版本号覆盖（重启应用后生效）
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
                placeholder="26.07.11"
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
                重新执行版本检测
              </Text>
            </TouchableOpacity>

            <Text
              style={[styles.inputLabel, styles.fieldSpacing, { color: theme['c-font-label'] }]}
            >
              当前本地公告 ID：{currentLocalId || '未设置'}
            </Text>
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              公告 ID 覆盖（用于公告推送的定向测试）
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
                placeholder="输入公告 ID"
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
                重新执行公告检查
              </Text>
            </TouchableOpacity>

            <Text
              style={[styles.inputLabel, styles.fieldSpacing, { color: theme['c-font-label'] }]}
            >
              系统 API Level：{realApi}（
              {realApi >= 29 ? `Android ${realApi - 19}` : 'Android < 10'}）
            </Text>
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              API Level 模拟（留空恢复系统真实值，重启应用后生效）。示例：29 对应 Android 10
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
                placeholder="28"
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
            description="播放器调试入口与音源缓存策略控制"
            expanded={!!expandedSections.player}
            onToggle={() => toggleSection('player')}
            theme={theme}
            landscape={isLandscape}
          >
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>
                  播放器调试模式
                </Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放器更多菜单中显示调试入口，支持指定 URL 直接播放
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
            description="渲染调试与高级功能配置项"
            expanded={!!expandedSections.experimental}
            onToggle={() => toggleSection('experimental')}
            theme={theme}
            landscape={isLandscape}
          >
            <View style={styles.toggleItem}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>逐字歌词调试</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  叠加显示字符测量框与已播进度遮罩，用于校验逐字歌词的渲染对齐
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>汽水音乐源</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  停用汽水音乐内容源，其搜索、歌单导入、转播、播放与歌词功能一并关闭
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>转播设置</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放设置中显示转播配置项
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>歌曲标识</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在歌曲更多菜单中提供各平台原生歌曲 ID 的查看与复制入口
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>均衡器</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放设置中显示均衡器与音效配置入口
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>背景高级配置</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  在播放详情页背景风格设置中展开蒙版与参数调试配置，默认关闭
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
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>凭证续期调试</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                  启用后显示登录凭证手动续期操作。凭证在应用启动时自动续期，此项仅供调试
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
                    {ckRefreshState === 'running' ? '续期中…' : '手动续期登录凭证'}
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
            description="本地音质识别结果与强制重检"
            expanded={!!expandedSections.media}
            onToggle={() => toggleSection('media')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              逐首重新读取本地歌曲的音质标记，结果持久化保存，详细日志输出至控制台。
            </Text>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleRecheckAllQualities}
              disabled={qualityRecheckState === 'running'}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                {qualityRecheckState === 'running' ? '重检进行中…' : '执行本地音质重检'}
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
            description="听歌统计数据校验与强制落盘"
            expanded={!!expandedSections.stats}
            onToggle={() => toggleSection('stats')}
            theme={theme}
            landscape={isLandscape}
          >
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
              输出播放条数、播放模式与音源分组摘要，用于校验在线、本地、Web 与小爱来源的统计计入情况。
            </Text>
            <TouchableOpacity
              style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleDumpStats}
            >
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
                输出听歌统计摘要
              </Text>
            </TouchableOpacity>
          </DebugSection>
          <DebugSection
            title="控制台日志开关"
            description="控制各业务模块的日志输出范围"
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
})
