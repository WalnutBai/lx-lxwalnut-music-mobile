import { memo, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import { BackHandler, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { setSettingDetailTitle } from '@/core/common'
import Basic from '../settings/Basic'
import Player from '../settings/Player'
import LyricDesktop from '../settings/LyricDesktop'
import Search from '../settings/Search'
import List from '../settings/List'
import Sync from '../settings/Sync'
import Download from '../settings/Download'
import Backup from '../settings/Backup'
import Other from '../settings/Other'
import Version from '../settings/Version'
import About from '../settings/About'
import ThemeScreen from '../settings/ThemeScreen'
import PlatformScreen from '../settings/PlatformScreen'
import SourceManage from '../settings/SourceManage'
import Sound from '../settings/Sound'

type GroupId = 'play' | 'basic' | 'content' | 'lyric_theme' | 'download' | 'data' | 'about' | 'other'

type SettingGroup = {
  id: GroupId
  title: string
  description: string
  icon: string
  components: ComponentType[]
}

const GROUPS: SettingGroup[] = [
  {
    id: 'play',
    title: '播放设置',
    description: '播放、平台、音源与声音效果',
    icon: 'play',
    components: [Player, PlatformScreen, SourceManage, Sound],
  },
  {
    id: 'basic',
    title: '基础设置',
    description: '应用启动、布局、语言与基础操作',
    icon: 'setting',
    components: [Basic],
  },
  {
    id: 'content',
    title: '搜索与歌单',
    description: '搜索内容与管理播放列表',
    icon: 'search-2',
    components: [Search, List],
  },
  {
    id: 'lyric_theme',
    title: '歌词与主题',
    description: '歌词显示、桌面歌词与界面外观',
    icon: 'lyric-on',
    components: [LyricDesktop, ThemeScreen],
  },
  {
    id: 'download',
    title: '下载管理',
    description: '下载任务、音质与文件处理',
    icon: 'download-2',
    components: [Download],
  },
  {
    id: 'data',
    title: '数据管理',
    description: '备份恢复、同步与数据维护',
    icon: 'sd-card',
    components: [Backup, Sync],
  },
  {
    id: 'about',
    title: '应用信息',
    description: '软件更新、版本与项目介绍',
    icon: 'available_updates',
    components: [Version, About],
  },
  {
    id: 'other',
    title: '其他设置',
    description: '缓存、日志与内容规则',
    icon: 'eraser',
    components: [Other],
  },
]

const GroupRow = memo(({ group, onPress }: { group: SettingGroup; onPress: () => void }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={[styles.groupRow, { borderBottomColor: theme['c-border-background'] }]}
      onPress={onPress}
      activeOpacity={0.65}
      accessibilityRole="button"
      accessibilityLabel={group.title}
    >
      <Icon name={group.icon} size={22} color={theme['c-font']} />
      <View style={styles.groupInfo}>
        <Text size={16} weight="600">{group.title}</Text>
        <Text size={13} color={theme['c-font-label']} numberOfLines={1}>{group.description}</Text>
      </View>
      <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
    </TouchableOpacity>
  )
})

export default memo(() => {
  const theme = useTheme()
  const soundEnabled = useSettingValue('player.isEnableSoundSetting')
  const [groupId, setGroupId] = useState<GroupId | null>(null)
  const group = useMemo(() => GROUPS.find((item) => item.id === groupId) ?? null, [groupId])
  const groups = useMemo(
    () => soundEnabled ? GROUPS : GROUPS.map((item) => item.id === 'play' ? { ...item, components: item.components.filter((component) => component !== Sound) } : item),
    [soundEnabled]
  )

  const goBack = useCallback(() => {
    if (!groupId) return false
    global.lx.settingDetailActive = false
    setSettingDetailTitle(null)
    setGroupId(null)
    return true
  }, [groupId])

  const openGroup = useCallback((nextGroupId: GroupId) => {
    const nextGroup = GROUPS.find((item) => item.id === nextGroupId)
    setSettingDetailTitle(nextGroup?.title ?? null)
    global.lx.settingDetailActive = true
    setGroupId(nextGroupId)
  }, [])
  useEffect(() => {
    global.lx.settingDetailBackHandler = goBack
    return () => {
      if (global.lx.settingDetailBackHandler === goBack) global.lx.settingDetailBackHandler = null
    }
  }, [goBack])

  useEffect(() => {
    return () => setSettingDetailTitle(null)
  }, [])

  if (group) {
    return (
      <View style={styles.container}>
        <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.detailContent}>
          {group.components.map((Component, index) => <Component key={`${group.id}_${index}`} />)}
        </ScrollView>
      </View>
    )
  }

  return (
    <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.content}>
      {groups.map((item) => <GroupRow key={item.id} group={item} onPress={() => openGroup(item.id)} />)}
    </ScrollView>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 15, paddingVertical: 8 },
  detailContent: { paddingHorizontal: 15, paddingVertical: 15 },
  groupRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  groupInfo: { flex: 1, gap: 4, marginLeft: 14, marginRight: 10 },
  backRow: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
})
