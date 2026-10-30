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
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useFontSize } from '@/store/common/hook'
import { setSettingDetailTitle } from '@/core/common'
import { refreshPlatformAccounts } from '@/core/platformAccount'
import { consumeSettingSolo } from '@/core/settingSoloRequest'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { isDockLayout } from '@/screens/Home/Vertical/uiLayout'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { scaleSizeW, scaleSizeH, getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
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

// 「单节独占」跳转（2026-10-03，样式四「我的 → 插件管理」入口）：
// 两个入口不进独立屏，而是直接跳进设置容器，详情层只挂对应的一个 Section。
// Section 组件本体（settings/SourceManage / settings/SourceTest）零改动。
const SOLO_SECTIONS = {
  sourceManage: { component: SourceManage, titleKey: 'setting_source_manage' },
  sourceTest: { component: SourceTest, titleKey: 'setting_basic_source_test_title' },
} as const
type SoloSectionKey = keyof typeof SOLO_SECTIONS

const GroupRow = memo(({ group, scale, onPress }: { group: SettingGroup; scale: number; onPress: () => void }) => {
  const theme = useTheme()
  const fontSizeMultiplier = useFontSize()
  // 等比缩放：文字、图标、间距共用同一系数（scale = 卡片实际宽 / 设计宽 375），
  // 卡片内部比例与设计稿（375dp 基准）完全一致，任何设备观感统一
  const s = (size: number) => Math.round(size * scale)
  // 文字额外乘应用内字体大小设置，与全局 Text 行为保持一致
  const st = (size: number) => Math.round(size * scale * fontSizeMultiplier)
  return (
    <SectionCard contentStyle={styles.groupCard}>
      <TouchableOpacity
        style={[styles.groupRow, { minHeight: s(72), paddingHorizontal: s(20), paddingVertical: s(10) }]}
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
          <Text size={13} color={theme['c-font-label']} numberOfLines={1} style={{ fontSize: st(13) }}>
            {group.description}
          </Text>
        </View>
        <Icon name="chevron-right" rawSize={s(17)} color={theme['c-font-label']} />
      </TouchableOpacity>
    </SectionCard>
  )
})

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const isHorizontalMode = useHorizontalMode()
  const { width } = useWindowSize()
  // 等比缩放锚点 = 卡片实际宽度 ÷ 设计宽 375（由布局开销反推，精确解）：
  // 竖屏单列：卡片宽 = W - 2×15(页面边距)           → scale = W / (375 + 30)
  // 横屏双列：卡片宽 = (W - 2×15 - 2×5) / 2         → scale = W / (2×375 + 2×15 + 2×5)
  // 文字/图标/间距全部同乘该系数，卡片比例与 375dp 设计稿完全一致
  const cardScale = useMemo(() => {
    if (!width) return 1
    return isHorizontalMode ? width / 790 : width / 405
  }, [isHorizontalMode, width])
  // 详情页容器内边距用阻尼页缩放（见 getPageScaleSoft）：手机 k=1 与原
  // getIconSize(15) 同值；大屏 ≈1.45，与详情内容（Section/CheckBox 等
  // 同款阻尼系数）保持一致
  const detailK = getPageScaleSoft(width)
  const s = useCallback((size: number) => Math.round(size * cardScale), [cardScale])
  const soundEnabled = useSettingValue('player.isEnableSoundSetting')
  // 双 Dock 布局（样式四）下：音源管理/音源测试已独立到「我的 → 插件管理」，设置里不再出现（功能本体零改动）
  // ⚠️ 判断必须走 `isDockLayout`，**不许写 `=== 'v4'`**：`MyPage` 也由同一处条件渲染，
  //    （`Vertical/Content.tsx:127` 的 `useDockShell` 分支里 `:139` 渲染 `MyPage`，插件卡在 `MyPage.tsx:538-570`），
  //    写死 'v4' 会让同一功能出现两个入口（设置里一份 + 我的页插件卡一份）。
  const uiLayout = useSettingValue('list.uiLayout')
  const useDockShell = isDockLayout(uiLayout)
  const [groupId, setGroupId] = useState<GroupId | null>(null)
  const groups = useMemo(() => {
    let list = soundEnabled
      ? GROUPS
      : GROUPS.map((item) =>
          item.id === 'play'
            ? { ...item, components: item.components.filter((component) => component !== Sound) }
            : item
        )
    if (useDockShell) {
      list = list.map((item) =>
        item.id === 'play'
          ? {
              ...item,
              components: item.components.filter(
                (component) => component !== SourceManage && component !== SourceTest
              ),
            }
          : item
      )
    }
    return list
  }, [soundEnabled, uiLayout])
  const group = useMemo(() => groups.find((item) => item.id === groupId) ?? null, [groupId, groups])
  // 「单节独占」详情：由「我的 → 插件管理」入口发起，详情层只挂一个 Section（见 SOLO_SECTIONS）
  const [soloGroup, setSoloGroup] = useState<SettingGroup | null>(null)
  // 跳转发起时设置页可能尚未挂载，请求经 settingSoloRequest 模块传递、挂载时消费
  useEffect(() => {
    const key = consumeSettingSolo()
    if (!key) return
    const title = t(SOLO_SECTIONS[key].titleKey)
    setSoloGroup({
      id: 'play',
      title,
      description: '',
      icon: '',
      components: [SOLO_SECTIONS[key].component],
    })
    setSettingDetailTitle(title)
    // 顶栏返回箭头与硬件返回都优先看 settingDetailTitle（见 Header / Setting/index），
    // 无需再置 global.lx.settingDetailActive
  }, [t])
  const activeGroup = group ?? soloGroup
  const [refreshingAccounts, setRefreshingAccounts] = useState(false)

  const refreshAccounts = useCallback(() => {
    if (refreshingAccounts) return
    setRefreshingAccounts(true)
    void refreshPlatformAccounts().finally(() => setRefreshingAccounts(false))
  }, [refreshingAccounts])

  const goBack = useCallback(() => {
    if (!groupId && !soloGroup) return false
    global.lx.settingDetailActive = false
    setSettingDetailTitle(null)
    setGroupId(null)
    const wasSolo = soloGroup != null
    setSoloGroup(null)
    // 独占详情的返回不回分组列表：通知内容层切回「我的」tab 并还原 nav 页
    if (wasSolo) global.app_event.settingSoloBack()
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
        style={[activeGroup ? styles.hiddenPage : styles.visiblePage, { backgroundColor: 'transparent' }]}
        pointerEvents={activeGroup ? 'none' : 'auto'}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: s(15) },
          isHorizontalMode && styles.contentHorizontal,
          { paddingBottom: bottomSafePadding },
        ]}
      >
        {groups.map((item) => (
          <View
            key={item.id}
            style={isHorizontalMode ? [styles.groupHalf, { paddingHorizontal: s(5) }] : styles.groupFull}
          >
            <GroupRow group={item} scale={cardScale} onPress={() => openGroup(item.id)} />
          </View>
        ))}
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
            refreshControl={
              activeGroup.id === 'platform' ? (
                <RefreshControl refreshing={refreshingAccounts} onRefresh={refreshAccounts} />
              ) : undefined
            }
          >
            {activeGroup.components.map((Component, index) => (
              <Component key={`${activeGroup.id}_${index}`} />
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
  // 水平尺寸随卡片等比缩放（见 cardScale），静态表只保留不随缩放的属性
  content: { paddingVertical: scaleSizeH(8) },
  contentHorizontal: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
  groupHalf: { width: '50%' },
  groupFull: { width: '100%' },
  // 详情页内边距走与文字同档的 1.3 封顶缩放：详情页内容（文字/控件）
  // 都封顶 1.3 倍，边距若走 scaleSizeH（3.1 封顶 × 字体倍率）会在大屏
  // 设备上被放到远超内容的空旷程度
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
