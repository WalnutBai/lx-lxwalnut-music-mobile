import { memo, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useNavActiveId } from '@/store/common/hook'
import commonState from '@/store/common/state'
import { setNavActiveId, setSettingDetailTitle } from '@/core/common'
import { consumeSettingSolo, subscribeSettingSolo } from '@/core/settingSoloRequest'
import { useWindowSize } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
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
import { EnterAnimProvider } from '../components/EnterAnim'
import { useAk } from '../prts'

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
const GROUP_EN: Record<GroupId, string> = {
  basic: 'BASIC',
  play: 'PLAYER',
  content: 'SEARCH',
  lyric: 'LYRIC',
  data: 'DATA',
  about: 'ABOUT',
}

const GROUP_ROW_HEIGHT = 82
const INDEX_COL_WIDTH = 42
const CARD_RADIUS = 0

const SOLO_SECTIONS = {
  sourceTest: { components: [SourceTest], titleKey: 'setting_basic_source_test_title' },
} as const

const GroupRow = memo(
  ({ group, index, onPress }: { group: SettingGroup; index: number; onPress: () => void }) => {
    const { ak, s } = useAk()

    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={group.title}
        style={({ pressed }) => ({
          height: s(GROUP_ROW_HEIGHT),
          borderRadius: s(CARD_RADIUS),
          backgroundColor: ak.tile,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          flexDirection: 'row',
          alignItems: 'center',
          overflow: 'hidden',
          marginBottom: s(10),
          opacity: pressed ? 0.72 : 1,
        })}
      >
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: s(2),
            backgroundColor: ak.accent,
          }}
        />
        <Text
          size={24}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            width: s(INDEX_COL_WIDTH),
            marginLeft: s(16),
            fontSize: setSpText(24),
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(24) * 0.1,
          }}
        >
          {String(index + 1).padStart(2, '0')}
        </Text>
        <View
          style={{
            width: StyleSheet.hairlineWidth,
            alignSelf: 'stretch',
            backgroundColor: ak.borderSubtle,
            marginVertical: s(12),
          }}
        />
        <View style={{ flex: 1, minWidth: 0, paddingLeft: s(14) }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(8) }}>
            <Text
              size={16}
              color={ak.fg}
              numberOfLines={1}
              style={{ fontSize: setSpText(16), fontWeight: '700', flexShrink: 0 }}
            >
              {group.title}
            </Text>
            <Text
              size={9}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                fontSize: setSpText(9),
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(9) * 0.16,
                flexShrink: 1,
              }}
            >
              {GROUP_EN[group.id]}
            </Text>
          </View>
          <Text
            size={12}
            color={ak.fgMuted}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ marginTop: s(6), fontSize: setSpText(12), lineHeight: s(15) }}
          >
            {group.description}
          </Text>
        </View>
        <Text
          size={14}
          color={ak.fgMuted}
          style={{ marginLeft: s(10), marginRight: s(18), fontSize: setSpText(14) }}
        >
          ›
        </Text>
      </Pressable>
    )
  }
)

export default memo(() => {
  const { ak, s } = useAk()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const { width } = useWindowSize()
  const detailK = getPageScaleSoft(width)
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

    if (wasSolo) {
      global.app_event.settingSoloBack()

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
          {
            paddingTop: s(10),
            paddingHorizontal: s(16),
            paddingBottom: bottomSafePadding,
          },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8), marginBottom: s(8) }}>
          <Text
            size={11.5}
            color={ak.fgSecondary}
            numberOfLines={1}
            style={{
              fontSize: setSpText(11.5),
              fontWeight: '800',
              letterSpacing: s(11.5) * 0.06,
            }}
          >
            设置分组
          </Text>
          <Text
            size={8.5}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              fontSize: setSpText(8.5),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(8.5) * 0.18,
            }}
          >
            GROUPS
          </Text>
          <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: ak.borderSubtle }} />
          <Text
            size={9}
            color={ak.fgSubtle}
            style={{
              fontSize: setSpText(9),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(9) * 0.14,
            }}
          >
            {String(groups.length).padStart(2, '0')}
          </Text>
        </View>
        <EnterAnimProvider>
          {groups.map((item, index) => (
            <GroupRow
              key={item.id}
              group={item}
              index={index}
              onPress={() => openGroup(item.id)}
            />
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

  detailContent: {
    paddingHorizontal: getIconSize(15),
    paddingVertical: getIconSize(15),
  },
})
