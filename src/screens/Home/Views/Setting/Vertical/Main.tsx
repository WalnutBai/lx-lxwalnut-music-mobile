import { memo, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { setSettingDetailTitle } from '@/core/common'
import { refreshPlatformAccounts } from '@/core/platformAccount'
import { useHorizontalMode } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Basic from '../settings/Basic'
import { PlayerStrategySettings, PlayerStyleSettings } from '../settings/Player'
import PlayerLayoutSettings from '../settings/PlayerLayoutSettings'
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
import SourceTest from '../settings/SourceTest'
import Sound from '../settings/Sound'
import { SectionCard } from '../components/Section'

type GroupId = 'play' | 'platform' | 'basic' | 'content' | 'theme' | 'download' | 'data' | 'about'

type SettingGroup = {
  id: GroupId
  title: string
  description: string
  icon: string
  components: ComponentType[]
}

const GROUPS: SettingGroup[] = [
  {
    id: 'platform',
    title: '平台设置',
    description: '网易、QQ、酷狗账号与接口配置',
    icon: 'music_time',
    components: [PlatformScreen],
  },
  {
    id: 'basic',
    title: '基础设置',
    description: '应用启动、布局、语言与基础操作',
    icon: 'setting',
    components: [Basic],
  },
  {
    id: 'play',
    title: '播放设置',
    description: '播放、播放器布局、音源与声音效果',
    icon: 'play',
    components: [
      PlayerStyleSettings,
      PlayerLayoutSettings,
      SourceManage,
      SourceTest,
      PlayerStrategySettings,
      Sound,
    ],
  },
  {
    id: 'content',
    title: '搜索与列表',
    description: '搜索内容与管理播放列表',
    icon: 'search-2',
    components: [Search, List],
  },
  {
    id: 'theme',
    title: '主题与布局',
    description: '主题、背景、界面外观与桌面歌词',
    icon: 'theme',
    components: [ThemeScreen],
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
    description: '备份、同步、缓存、日志与内容规则',
    icon: 'sd-card',
    components: [Backup, Sync, Other],
  },
  {
    id: 'about',
    title: '应用信息',
    description: '软件更新、版本与项目介绍',
    icon: 'available_updates',
    components: [Version, About],
  },
]
const SVG_ICONS: Partial<Record<GroupId, string>> = {
  play: 'setting-play',
  platform: 'account-permissions',
  basic: 'setting-basic',
  theme: 'setting-theme',
  data: 'setting-data',
  about: 'setting-other',
}
const LARGE_SVG_ICONS: Partial<Record<GroupId, true>> = {
  play: true,
  theme: true,
}

const GroupRow = memo(({ group, onPress }: { group: SettingGroup; onPress: () => void }) => {
  const theme = useTheme()
  return (
    <SectionCard contentStyle={styles.groupCard}>
      <TouchableOpacity
        style={styles.groupRow}
        onPress={onPress}
        activeOpacity={0.65}
        accessibilityRole="button"
        accessibilityLabel={group.title}
      >
        <View style={styles.groupIcon}>
          {SVG_ICONS[group.id] ? (
            <SvgIcon
              name={SVG_ICONS[group.id]!}
              size={LARGE_SVG_ICONS[group.id] ? 28.6 : 22}
              color={theme['c-font']}
            />
          ) : (
            <Icon name={group.icon} size={22} color={theme['c-font']} />
          )}
        </View>
        <View style={styles.groupInfo}>
          <Text size={16} weight="600">
            {group.title}
          </Text>
          <Text size={13} color={theme['c-font-label']} numberOfLines={1}>
            {group.description}
          </Text>
        </View>
        <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
      </TouchableOpacity>
    </SectionCard>
  )
})

export default memo(() => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const isHorizontalMode = useHorizontalMode()
  const soundEnabled = useSettingValue('player.isEnableSoundSetting')
  const [groupId, setGroupId] = useState<GroupId | null>(null)
  const groups = useMemo(
    () =>
      soundEnabled
        ? GROUPS
        : GROUPS.map((item) =>
            item.id === 'play'
              ? { ...item, components: item.components.filter((component) => component !== Sound) }
              : item
          ),
    [soundEnabled]
  )
  const group = useMemo(() => groups.find((item) => item.id === groupId) ?? null, [groupId, groups])
  const [refreshingAccounts, setRefreshingAccounts] = useState(false)

  const refreshAccounts = useCallback(() => {
    if (refreshingAccounts) return
    setRefreshingAccounts(true)
    void refreshPlatformAccounts().finally(() => setRefreshingAccounts(false))
  }, [refreshingAccounts])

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
    const handleOpenGroup = (nextGroupId: string) => {
      if (GROUPS.some((item) => item.id === nextGroupId)) openGroup(nextGroupId as GroupId)
    }
    global.app_event.on('openSettingGroup', handleOpenGroup)
    return () => global.app_event.off('openSettingGroup', handleOpenGroup)
  }, [openGroup])
  useEffect(() => {
    global.lx.settingDetailBackHandler = goBack
    return () => {
      if (global.lx.settingDetailBackHandler === goBack) global.lx.settingDetailBackHandler = null
    }
  }, [goBack])

  useEffect(() => {
    return () => setSettingDetailTitle(null)
  }, [])

  return (
    <View style={styles.container}>
      <ScrollView
        style={[group ? styles.hiddenPage : styles.visiblePage, { backgroundColor: 'transparent' }]}
        pointerEvents={group ? 'none' : 'auto'}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={[styles.content, isHorizontalMode && styles.contentHorizontal, { paddingBottom: bottomSafePadding }]}
      >
        {groups.map((item) => (
          <View key={item.id} style={isHorizontalMode ? styles.groupHalf : styles.groupFull}>
            <GroupRow group={item} onPress={() => openGroup(item.id)} />
          </View>
        ))}
      </ScrollView>
      {group ? (
        <View style={StyleSheet.absoluteFill}>
          <ScrollView
            keyboardShouldPersistTaps="always"
            contentContainerStyle={[styles.detailContent, { paddingBottom: bottomSafePadding }]}
            style={{ backgroundColor: 'transparent' }}
            refreshControl={
              group.id === 'platform' ? (
                <RefreshControl refreshing={refreshingAccounts} onRefresh={refreshAccounts} />
              ) : undefined
            }
          >
            {group.components.map((Component, index) => (
              <Component key={`${group.id}_${index}`} />
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
  visiblePage: { flex: 1 },
  hiddenPage: { flex: 1, opacity: 0 },
  // paddingBottom 统一留出悬浮迷你播放器的高度，避免最后一项被胶囊盖住点不到
  content: { paddingHorizontal: 15, paddingVertical: 8 },
  contentHorizontal: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
  groupHalf: { width: '50%', paddingHorizontal: 5 },
  groupFull: { width: '100%' },
  detailContent: {
    paddingHorizontal: 15,
    paddingVertical: 15,
  },
  groupCard: { paddingHorizontal: 0, paddingVertical: 0 },
  groupRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  groupIcon: { width: 28.6, alignItems: 'center', justifyContent: 'center' },
  groupInfo: { flex: 1, gap: 4, marginLeft: 14, marginRight: 10 },
  backRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
})
