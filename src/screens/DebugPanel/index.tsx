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
import { COMPONENT_IDS } from '@/config/constant'
import announcementActions from '@/store/announcement/action'
import { recheckAnnouncement } from '@/core/announcement'
import { checkUpdate } from '@/core/version'
import { useVersionInfo } from '@/store/version/hook'
import { getListRenderLog, subscribeListRenderLog, clearListRenderLog, recheckLast, type ListRenderDiagnostic } from '@/utils/listRenderLog'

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
  { key: 'source_test', label: '源测试日志', description: '控制控制台中 [源测试] 日志输出' },
  { key: 'player_quality', label: '播放器实际音质展示日志', description: '控制控制台中 [播放策略][音质验证] 等日志输出' },
]

const loadToggles = async (): Promise<Record<string, boolean>> => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) return JSON.parse(saved)
  } catch {}
  return LOG_TOGGLES.reduce((acc, item) => ({ ...acc, [item.key]: true }), {})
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
  const debugLyricOverlay = useSettingValue('player.debugLyricOverlay') as boolean
  const [listRenderDiags, setListRenderDiags] = useState<ListRenderDiagnostic[]>([])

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
      setLoaded(true)
    })
    return () => { removeComponentId(componentId) }
  }, [componentId])

  useEffect(() => {
    setListRenderDiags(getListRenderLog())
    const unsub = subscribeListRenderLog(setListRenderDiags)
    return unsub
  }, [])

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

        <DebugCacheModeSection theme={theme} />

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>列表渲染诊断</Text>
          <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>
            需先在“其他设置”开启“启用列表渲染日志”，打开歌单/排行榜后自动记录。
          </Text>
          <View style={styles.btnRow}>
            <TouchableOpacity style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]} onPress={() => recheckLast()}>
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>重新检测</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.recheckBtn, { backgroundColor: theme['c-button-background'] }]} onPress={() => { clearListRenderLog(); setListRenderDiags([]) }}>
              <Text style={[styles.recheckBtnText, { color: theme['c-primary'] }]}>清空</Text>
            </TouchableOpacity>
          </View>
          {listRenderDiags.length === 0 ? (
            <Text style={[styles.inputLabel, { color: theme['c-font-label'] }]}>暂无数据</Text>
          ) : (
            listRenderDiags.slice(0, 10).map((d) => (
              <View key={d.id} style={[styles.renderCard, { borderBottomColor: theme['c-divider'] }]}>
                <Text style={[styles.renderStatus, { color: d.abnormal ? 'red' : 'green' }]}>
                  {d.abnormal ? '异常' : '正常'} · {d.time}
                </Text>
                <Text style={[styles.renderLine, { color: theme['c-font-label'] }]}>{`listId: ${d.listId}`}</Text>
                <Text style={[styles.renderLine, { color: theme['c-font'] }]}>{`应渲染: ${d.shouldRender}    实际渲染: ${d.actuallyRendered}`}</Text>
                <Text style={[styles.renderReason, { color: theme['c-font-label'] }]}>{d.reason}</Text>
                {d.timeline && d.timeline.length > 0 && (
                  <View style={styles.timelineWrap}>
                    {d.timeline.filter(e => e.event.includes('[VL Fix]')).map((e, i) => (
                      <Text key={i} style={[styles.timelineFix, { color: '#ff9800' }]}>
                        {'🛠 '}{e.event}
                      </Text>
                    ))}
                    {d.timeline.filter(e => !e.event.includes('[VL Fix]')).slice(0, 3).map((e, i) => (
                      <Text key={i} style={[styles.timelineItem, { color: theme['c-font-label'] }]}>
                        {'▸ '}{e.event}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            ))
          )}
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
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: scaleSizeH(8),
  },
  renderCard: {
    paddingVertical: scaleSizeH(8),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  renderStatus: {
    fontSize: scaleSizeW(13),
    fontWeight: 'bold',
    marginBottom: scaleSizeH(4),
  },
  renderLine: {
    fontSize: scaleSizeW(13),
    lineHeight: scaleSizeH(18),
  },
  renderReason: {
    fontSize: scaleSizeW(12),
    lineHeight: scaleSizeH(16),
    marginTop: scaleSizeH(4),
  },
  timelineWrap: {
    marginTop: scaleSizeH(6),
    paddingLeft: scaleSizeW(4),
  },
  timelineFix: {
    fontSize: scaleSizeW(12),
    lineHeight: scaleSizeH(16),
    fontWeight: '600',
    marginBottom: scaleSizeH(2),
  },
  timelineItem: {
    fontSize: scaleSizeW(11),
    lineHeight: scaleSizeH(14),
  },
})
