import { memo, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import { Animated, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useFontSize, useNavActiveId } from '@/store/common/hook'
import commonState from '@/store/common/state'
import { setNavActiveId, setSettingDetailTitle } from '@/core/common'
import { consumeSettingSolo, subscribeSettingSolo } from '@/core/settingSoloRequest'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { scaleSizeW, scaleSizeH, getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import Basic from '../settings/Basic'
import { PlayerStrategySettings, PlayerStyleSettings } from '../settings/Player'
import PlayerLayoutSettings from '../settings/PlayerLayoutSettings'
import Content from '../settings/Content'
import Sync from '../settings/Sync'
import Backup from '../settings/Backup'
import Other from '../settings/Other'
import About from '../settings/About'
import LyricDesktopGroup from '../settings/LyricDesktop/Group'

import SourceTest from '../settings/SourceTest'
import { SectionCard } from '../components/Section'
import { EnterAnimProvider } from '../components/EnterAnim'

/*
  2026-11-02：`theme`（主题与布局）整组移出 —— 变成侧栏「主题管理」独立页（`Home/Views/Theme`）。
  ⚠️ 但**桌面歌词没有跟着走**：用户明确「我只是把主题设置单独拉出来，并不是说把歌词也带出来」，
  所以它留在设置首页，用 `lyric` 这一组占住原来「主题与布局」的位置（content 之后、data 之前）。
*/
type GroupId = 'play' | 'basic' | 'content' | 'lyric' | 'data' | 'about'

type SettingGroup = {
  id: GroupId
  title: string
  description: string
  icon: string
  components: ComponentType[]
}

const GROUPS: SettingGroup[] = [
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
    description: '播放、播放器布局与声音效果',
    icon: 'play',
    components: [PlayerStyleSettings, PlayerLayoutSettings, PlayerStrategySettings],
  },
  {
    id: 'content',
    title: '搜索与列表',
    description: '搜索内容与管理播放列表',
    icon: 'search-2',
    components: [Content],
  },
  {
    id: 'lyric',
    title: '桌面歌词',
    description: '桌面歌词的显示、样式与对齐',
    icon: 'music_time',
    components: [LyricDesktopGroup],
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
    components: [About],
  },
]
const SVG_ICONS: Partial<Record<GroupId, string>> = {
  play: 'setting-play',
  basic: 'setting-basic',
  data: 'setting-data',
  about: 'setting-other',
}
const LARGE_SVG_ICONS: Partial<Record<GroupId, true>> = {
  play: true,
}

const SOLO_SECTIONS = {
  sourceTest: { components: [SourceTest], titleKey: 'setting_basic_source_test_title' },
} as const

const GroupRow = memo(
  ({ group, scale, onPress }: { group: SettingGroup; scale: number; onPress: () => void }) => {
    const theme = useTheme()
    const fontSizeMultiplier = useFontSize()
    const s = (size: number) => Math.round(size * scale)
    const st = (size: number) => Math.round(size * scale * fontSizeMultiplier)
    // 入场动画由 `SectionCard` 本体负责（2026-11-04 下沉），这里不要再包一层
    return (
      <SectionCard contentStyle={styles.groupCard}>
        <TouchableOpacity
          style={[
            styles.groupRow,
            { minHeight: s(72), paddingHorizontal: s(20), paddingVertical: s(10) },
          ]}
          onPress={onPress}
          activeOpacity={0.65}
          accessibilityRole="button"
          accessibilityLabel={group.title}
        >
          <View style={[styles.groupIcon, { width: s(28.6) }]}>
            {SVG_ICONS[group.id] ? (
              <SvgIcon
                name={SVG_ICONS[group.id]!}
                rawSize={LARGE_SVG_ICONS[group.id] ? s(28.6) : s(22)}
                color={theme['c-font']}
              />
            ) : (
              <Icon name={group.icon} rawSize={s(22)} color={theme['c-font']} />
            )}
          </View>
          <View style={[styles.groupInfo, { gap: s(4), marginLeft: s(14), marginRight: s(10) }]}>
            <Text size={16} weight="600" style={{ fontSize: st(16) }}>
              {group.title}
            </Text>
            <Text
              size={13}
              color={theme['c-font-label']}
              numberOfLines={1}
              style={{ fontSize: st(13) }}
            >
              {group.description}
            </Text>
          </View>
          <Icon name="chevron-right" rawSize={s(17)} color={theme['c-font-label']} />
        </TouchableOpacity>
      </SectionCard>
    )
  }
)

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const isHorizontalMode = useHorizontalMode()
  const { width } = useWindowSize()
  const cardScale = useMemo(() => {
    if (!width) return 1
    return isHorizontalMode ? width / 790 : width / 405
  }, [isHorizontalMode, width])
  const detailK = getPageScaleSoft(width)
  const s = useCallback((size: number) => Math.round(size * cardScale), [cardScale])
  const [groupId, setGroupId] = useState<GroupId | null>(null)
  const groups = useMemo(() => GROUPS, [])
  const group = useMemo(() => groups.find((item) => item.id === groupId) ?? null, [groupId, groups])
  const [soloGroup, setSoloGroup] = useState<SettingGroup | null>(null)
  const applySolo = useCallback(() => {
    const key = consumeSettingSolo()
    if (!key) return
    const title = t(SOLO_SECTIONS[key].titleKey)
    setGroupId(null)
    setSoloGroup({
      id: 'play',
      title,
      description: '',
      icon: '',
      components: [...SOLO_SECTIONS[key].components],
    })
    setSettingDetailTitle(title)
  }, [t])
  useEffect(() => {
    applySolo()
    return subscribeSettingSolo(applySolo)
  }, [applySolo])
  /*
    ⚠️ 2026-11-03 用户：「进了设置界面，它直接变成音源测试界面，再也回不去」。
    根因：`soloGroup` 是组件内 state，而设置页在 Dock 里**常驻不卸载** ——
    从插件管理点「音源测试」进来后，这个 state 就一直留着；
    之后再从侧栏点「设置」，看到的还是上一轮的独占详情。
    这里补一条：**只要离开设置页（nav 切走），就把独占详情清掉**，
    下次进设置一定是分组列表。
  */
  const navActiveId = useNavActiveId()
  useEffect(() => {
    if (navActiveId !== 'nav_setting' && soloGroup != null) {
      global.lx.settingDetailActive = false
      setSettingDetailTitle(null)
      setSoloGroup(null)
    }
  }, [navActiveId, soloGroup])
  const activeGroup = group ?? soloGroup

  const goBack = useCallback(() => {
    if (!groupId && !soloGroup) return false
    global.lx.settingDetailActive = false
    setSettingDetailTitle(null)
    setGroupId(null)
    const wasSolo = soloGroup != null
    setSoloGroup(null)
    // 独占详情（音源测试）的返回不回分组列表，而是还原进入前的 nav 页：插件管理 → 返回 = 回插件管理
    if (wasSolo) {
      global.app_event.settingSoloBack()
      // 横屏外壳（`Horizontal/*`）不挂 `Vertical/Content`，没有 `settingSoloBack` 的监听者，
      // 这里补一次还原；竖屏那边已经还原过，`setNavActiveId` 收到同 id 会直接 return。
      setNavActiveId(commonState.lastNavActiveId)
    }
    return true
  }, [groupId, soloGroup])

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
        style={[
          activeGroup ? styles.hiddenPage : styles.visiblePage,
          { backgroundColor: 'transparent' },
        ]}
        pointerEvents={activeGroup ? 'none' : 'auto'}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: s(15) },
          isHorizontalMode && styles.contentHorizontal,
          { paddingBottom: bottomSafePadding },
        ]}
      >
        {/* Provider 让 6 张分组卡依次入场（间隔 60ms，见 EnterAnim） */}
        <EnterAnimProvider>
          {groups.map((item) => (
            <View
              key={item.id}
              style={
                isHorizontalMode ? [styles.groupHalf, { paddingHorizontal: s(5) }] : styles.groupFull
              }
            >
              <GroupRow group={item} scale={cardScale} onPress={() => openGroup(item.id)} />
            </View>
          ))}
        </EnterAnimProvider>
      </ScrollView>
      {activeGroup ? (
        <View style={StyleSheet.absoluteFill}>
          <ScrollView
            keyboardShouldPersistTaps="always"
            contentContainerStyle={[
              styles.detailContent,
              {
                paddingBottom: bottomSafePadding,
                paddingHorizontal: Math.round(15 * detailK),
                paddingVertical: Math.round(15 * detailK),
              },
            ]}
            style={{ backgroundColor: 'transparent' }}
          >
            {/* 每次切换分组重新挂载 Provider → 各 Section 依次入场 */}
            <EnterAnimProvider key={activeGroup.id}>
              {activeGroup.components.map((Component, index) => (
                <Component key={`${activeGroup.id}_${index}`} />
              ))}
            </EnterAnimProvider>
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
  content: { paddingVertical: scaleSizeH(8) },
  contentHorizontal: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
  groupHalf: { width: '50%' },
  groupFull: { width: '100%' },
  detailContent: {
    paddingHorizontal: getIconSize(15),
    paddingVertical: getIconSize(15),
  },
  groupCard: { paddingHorizontal: 0, paddingVertical: 0 },
  groupRow: { flexDirection: 'row', alignItems: 'center' },
  groupIcon: { alignItems: 'center', justifyContent: 'center' },
  groupInfo: { flex: 1 },
  backRow: {
    height: scaleSizeH(52),
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(15),
    gap: scaleSizeW(8),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
})
