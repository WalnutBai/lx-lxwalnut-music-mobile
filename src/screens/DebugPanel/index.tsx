import { memo, useState, useEffect } from 'react'
import { View, Text, Switch, StyleSheet } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation'
import commonState from '@/store/common/state'
import { useStatusbarHeight } from '@/store/common/hook'
import StatusBar from '@/components/common/StatusBar'
import { getLogFilter, setLogFilter } from '@/utils/debugLog'

const STORAGE_KEY = 'debug_panel_log_filters'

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

const DebugPanel = memo(() => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    loadToggles().then(saved => {
      setToggles(saved)
      setLoaded(true)
    })
  }, [])

  const back = () => {
    void pop(commonState.componentIds[commonState.componentIds.length - 1]?.id!)
  }

  const handleToggle = (key: string, value: boolean) => {
    const newToggles = { ...toggles, [key]: value }
    setLogFilter(key, value)
    setToggles(newToggles)
  }

  if (!loaded) return null

  return (
    <View style={[styles.container, { backgroundColor: theme['c-background'] }]}>
      <StatusBar />
      <View style={[styles.header, { paddingTop: statusBarHeight + scaleSizeH(8), backgroundColor: theme['c-primary-background'] }]}>
        <Icon name="chevron-left" color={theme['c-font']} size={24} onPress={back} />
        <Text style={[styles.headerTitle, { color: theme['c-font'] }]}>调试面板</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.content}>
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
      </View>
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
})
