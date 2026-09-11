import { memo, useState, useEffect, useCallback } from 'react'
import { View, Text, Switch, StyleSheet, TextInput, TouchableOpacity, Alert, ScrollView } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation'
import commonState from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import StatusBar from '@/components/common/StatusBar'
import { getLogFilter, setLogFilter } from '@/utils/debugLog'
import { saveLocalAnnouncementId, getLocalAnnouncementId } from '@/utils/data'
import { updateSetting, setComponentId, removeComponentId } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { recheckAllQualities } from '@/screens/Home/Views/LocalMusic/store'
import { getPlayStatsList, flushPlayStats } from '@/core/player/playStatsStore'
import { COMPONENT_IDS } from '@/config/constant'
import announcementActions from '@/store/announcement/action'
import { recheckAnnouncement } from '@/core/announcement'
import { checkUpdate } from '@/core/version'
import { useVersionInfo } from '@/store/version/hook'
import { getRealAndroidApi, getFakeAndroidApi, setFakeAndroidApi } from '@/utils/androidVersion'

const STORAGE_KEY = 'debug_panel_log_filters'
const STORAGE_KEY_VERSION = 'debug_custom_version'
const STORAGE_KEY_ANNOUNCEMENT_ID = 'debug_custom_announcement_id'
const STORAGE_KEY_PLAYER_DEBUG = 'debug_player_mode'

type DebugCacheMode = 'none' | 'force-expire' | 'force-valid'
const CACHE_MODES: { key: DebugCacheMode; label: string; desc: string }[] = [
  { key: 'force-expire', label: '强制过期', desc: '验证修复：探活判失效→清缓存→同源重取' },
  { key: 'force-valid', label: '模拟假200', desc: '复现bug：探活判有效→过期URL进播放→可能切平台' },
]

const DebugCacheModeSection = memo(({ theme }: { theme: any }) => {
  const debugCacheMode = useSettingValue('player.debugCacheMode') as DebugCacheMode
  const debugInjectFakeUrl = useSettingValue('player.debugInjectFakeUrl') as boolean

  const setMode = useCallback((mode: DebugCacheMode) => {
    updateSetting({ 'player.debugCacheMode': mode })
  }, [])

  const setInjectFake = useCallback((value: boolean) => {
    updateSetting({ 'player.debugInjectFakeUrl': value })
  }, [])

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>缓存探活调试</Text>
      <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
        当前: {debugCacheMode === 'none' ? '正常' : CACHE_MODES.find(m => m.key === debugCacheMode)?.label ?? '正常'}
      </Text>
      {CACHE_MODES.map(m => (
        <View key={m.key} style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
          <View style={styles.toggleInfo}>
            <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>{m.label}</Text>
            <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>{m.desc}</Text>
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
  { key: 'source_test_detail', label: '音源日志详情', description: '开启后输出详细日志；关闭时隐藏 URL，仅保留关键结果' },
  { key: 'player_quality', label: '播放器实际音质展示日志', description: '控制控制台中 [播放策略][音质验证] 等日志输出' },
  { key: 'local_quality', label: '本地音质识别日志', description: '控制 [本地音质] 日志输出' },
  { key: 'play_stats', label: '听歌统计日志', description: '控制 [听歌统计] 日志输出' },
  { key: 'playlist_load', label: '歌单加载日志', description: '控制 [歌单加载] 日志输出，记录封面、介绍、控制栏加载状态' },
]

const loadToggles = async (): Promise<Record<string, boolean>> => {
  const defaults = LOG_TOGGLES.reduce<Record<string, boolean>>((acc, item) => {
    acc[item.key] = item.key !== 'source_test_detail'
    return acc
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
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  const [loaded, setLoaded] = useState(false)
  const [customVersion, setCustomVersion] = useState('')
  const [customAnnouncementId, setCustomAnnouncementId] = useState('')
  const [currentLocalId, setCurrentLocalId] = useState<string | null>(null)
  const [playerDebugEnabled, setPlayerDebugEnabled] = useState(false)
  const [fakeApi, setFakeApi] = useState('')
  const [realApi, setRealApi] = useState(0)
  const [qualityRecheckState, setQualityRecheckState] = useState<'idle' | 'running' | 'done'>('idle')
  const [qualityRecheckMsg, setQualityRecheckMsg] = useState('')
  const debugLyricOverlay = useSettingValue('player.debugLyricOverlay') as boolean
  const isEnableSlideSwitchSong = useSettingValue('player.isEnableSlideSwitchSong') as boolean
  const isEnableSoundSetting = useSettingValue('player.isEnableSoundSetting') as boolean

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
      getFakeAndroidApi().then(v => setFakeApi(v == null ? '' : String(v)))
      setLoaded(true)
    })
    return () => { removeComponentId(componentId) }
  }, [componentId])

  const back = () => {
    void pop(componentId)
  }

  const handleToggle = (key: string, value: boolean) => {
    const newToggles = { ...toggles, [key]: value }
    setLogFilter(key, value)
    setToggles(newToggles)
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
      <View style={[styles.header, { paddingTop: statusBarHeight + scaleSizeH(8), backgroundColor: theme['c-primary-background'] }]}>
        <Icon name="chevron-left" color={theme['c-font']} size={24} onPress={back} />
        <Text style={[styles.headerTitle, { color: theme['c-font'] }]}>调试面板</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.content}>
        {/* ===== 输入框组（置顶） ===== */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>版本号伪装</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>自定义版本号（重启后生效）</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, { color: theme['c-font'], backgroundColor: theme['c-content-background'], borderColor: theme['c-divider'] }]}
              value={customVersion}
              onChangeText={setCustomVersion}
              placeholder="例如: 25.01.01"
              placeholderTextColor={theme['c-font-label']}
            />
            <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]} onPress={handleSaveVersion}>
              <Text style={styles.saveBtnText}>保存</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]} onPress={handleRecheckVersion}>
            <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>重新检测版本</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>公告 ID 调试</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>当前本地公告 ID: {currentLocalId || '无'}</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>自定义本地公告 ID（用于触发公告弹窗）</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, { color: theme['c-font'], backgroundColor: theme['c-content-background'], borderColor: theme['c-divider'] }]}
              value={customAnnouncementId}
              onChangeText={setCustomAnnouncementId}
              placeholder="输入 ID 后点保存"
              placeholderTextColor={theme['c-font-label']}
            />
            <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]} onPress={handleSaveAnnouncementId}>
              <Text style={styles.saveBtnText}>保存</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]} onPress={handleRecheckAnnouncement}>
            <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>重新检查公告</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>安卓版本伪装</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
            真实 API level: {realApi}（{realApi >= 29 ? `Android ${realApi - 19}` : 'Android < 10'}）
          </Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
            伪装 API level（留空清除，重启后生效）。29=Android 10，28=Android 9，低于 29 会触发低版本兼容警告弹窗
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, { color: theme['c-font'], backgroundColor: theme['c-content-background'], borderColor: theme['c-divider'] }]}
              value={fakeApi}
              onChangeText={setFakeApi}
              placeholder="例如: 28"
              placeholderTextColor={theme['c-font-label']}
              keyboardType="numeric"
            />
            <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme['c-primary'] }]} onPress={handleSaveFakeApi}>
              <Text style={styles.saveBtnText}>保存</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ===== 开关组 ===== */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>播放器调试</Text>
          <View style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
            <View style={styles.toggleInfo}>
              <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>播放器 Debug 模式</Text>
              <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>开启后在播放器三点菜单中显示"Debug 模式"按钮，可直接输入 URL 播放</Text>
            </View>
            <Switch
              value={playerDebugEnabled}
              onValueChange={handlePlayerDebugToggle}
              trackColor={{ false: '#767577', true: theme['c-primary'] }}
              thumbColor={playerDebugEnabled ? '#fff' : '#f4f3f4'}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>歌词调试</Text>
          <View style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
            <View style={styles.toggleInfo}>
              <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>逐字歌词调试</Text>
              <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>开启后在逐字歌词上显示红绿色块：红块=文字实际宽度，绿块=已播遮罩位置，用于调试 clip 遮罩对齐</Text>
            </View>
            <Switch
              value={!!debugLyricOverlay}
              onValueChange={(v) => updateSetting({ 'player.debugLyricOverlay': v })}
              trackColor={{ false: '#767577', true: theme['c-primary'] }}
              thumbColor={debugLyricOverlay ? '#fff' : '#f4f3f4'}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>测试功能</Text>
          <View style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
            <View style={styles.toggleInfo}>
              <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>音频设置</Text>
              <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                控制「音频设置」（均衡器/音效）功能：关闭时从设置分组隐藏该入口
              </Text>
            </View>
            <Switch
              value={!!isEnableSoundSetting}
              onValueChange={(v) => updateSetting({ 'player.isEnableSoundSetting': v })}
              trackColor={{ false: '#767577', true: theme['c-primary'] }}
              thumbColor={isEnableSoundSetting ? '#fff' : '#f4f3f4'}
            />
          </View>
          <View style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
            <View style={styles.toggleInfo}>
              <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>滑动切歌</Text>
              <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>
                已从设置界面隐藏的实验功能：播放详情页左右滑动切歌。开启后生效
              </Text>
            </View>
            <Switch
              value={!!isEnableSlideSwitchSong}
              onValueChange={(v) => updateSetting({ 'player.isEnableSlideSwitchSong': v })}
              trackColor={{ false: '#767577', true: theme['c-primary'] }}
              thumbColor={isEnableSlideSwitchSong ? '#fff' : '#f4f3f4'}
            />
          </View>
        </View>

        <DebugCacheModeSection theme={theme} />

        {/* ===== 本地音质识别调试 ===== */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>本地音质识别调试</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
            手动触发一次全量音质重检（不跳过已有音质，逐首强制重读并记录日志）。
            打开下方「本地音质识别日志」开关后，可在控制台查看每首歌的原始参数与判定结果，用于排查识别是否正确。
          </Text>
          <TouchableOpacity
            style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'], marginTop: scaleSizeH(4) }]}
            onPress={handleRecheckAllQualities}
            disabled={qualityRecheckState === 'running'}
          >
            <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>
              {qualityRecheckState === 'running' ? '重检中…' : '手动重检本地音质'}
            </Text>
          </TouchableOpacity>
          {qualityRecheckMsg ? (
            <Text style={[styles.inputLabel, { color: theme['c-font-label'], marginTop: scaleSizeH(6) }]}>
              {qualityRecheckMsg}
            </Text>
          ) : null}
        </View>

        {/* ===== 听歌统计调试 ===== */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>听歌统计调试</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
            打印当前听歌统计的条数及按播放模式/音源的分组（结果见控制台 [听歌统计] 摘要），并强制落盘一次。
            用于排查 4 种播放模式（在线/本地/Web/小爱）是否都正确计入。
          </Text>
          <TouchableOpacity
            style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'], marginTop: scaleSizeH(4) }]}
            onPress={handleDumpStats}
          >
            <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>打印听歌统计摘要</Text>
          </TouchableOpacity>
        </View>

        {/* ===== 控制台日志开关（置底） ===== */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>控制台日志开关</Text>
          {LOG_TOGGLES.map(item => (
            <View key={item.key} style={[styles.toggleItem, { borderBottomColor: theme['c-divider'] }]}>
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleLabel, { color: theme['c-font'] }]}>{item.label}</Text>
                <Text style={[styles.toggleDescription, { color: theme['c-font-label'] }]}>{item.description}</Text>
              </View>
              <Switch
                value={toggles[item.key]}
                onValueChange={(value) => handleToggle(item.key, value)}
                trackColor={{ false: '#767577', true: theme['c-primary'] }}
                thumbColor={toggles[item.key] ? '#fff' : '#f4f3f4'}
              />
            </View>
          ))}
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
  section: { padding: scaleSizeW(16) },
  sectionTitle: { fontSize: scaleSizeW(14), fontWeight: '600', marginBottom: scaleSizeH(12), textTransform: 'uppercase' },
  toggleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scaleSizeH(12),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleInfo: { flex: 1, marginRight: scaleSizeW(12) },
  toggleLabel: { fontSize: scaleSizeW(16), marginBottom: scaleSizeH(2) },
  toggleDescription: { fontSize: scaleSizeW(12) },
  inputLabel: { fontSize: scaleSizeW(12), marginBottom: scaleSizeH(4) },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: scaleSizeH(8),
  },
  input: {
    flex: 1,
    height: scaleSizeH(40),
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: scaleSizeW(10),
    fontSize: scaleSizeW(14),
    marginRight: scaleSizeW(8),
  },
  saveBtn: {
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(10),
    borderRadius: 4,
  },
  saveBtnText: { color: '#fff', fontSize: scaleSizeW(14) },
  recheckBtn: {
    paddingVertical: scaleSizeH(10),
    borderRadius: 4,
    alignItems: 'center',
  },
  recheckBtnText: { fontSize: scaleSizeW(14) },
})
