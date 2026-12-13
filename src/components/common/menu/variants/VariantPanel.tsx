import { memo, useEffect, useMemo, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { Icon } from '../../Icon'
import PanelHandle from '../../PanelHandle'
import PanelSheetBackground from '../../PanelSheetBackground'
import Text from '../../Text'
import { MENU_TOKENS } from '../menuTokens'

import type { Menus } from '../../Menu'
import type { MusicActionSheetMusic } from '../../MusicActionSheetHeader'

interface Props<M extends Menus = Menus> {
  menus: M
  musicInfo?: MusicActionSheetMusic | null
  info?: { title: string; subtitle?: string; image?: string } | null
  maxHeight?: number
  onPress: (menu: M[number]) => void
  onHide: () => void
}

const ACTION_EN: Record<string, string> = {
  playLater: 'PLAY LATER',
  play: 'PLAY',
  playMv: 'PLAY MV',
  download: 'DOWNLOAD',
  add: 'ADD TO',
  move: 'MOVE TO',
  changePosition: 'REORDER',
  toggleSource: 'SWITCH SOURCE',
  copyName: 'SHARE TRACK',
  artistDetail: 'ARTIST',
  albumDetail: 'ALBUM',
  similarSongs: 'SIMILAR',
  musicSourceDetail: 'SOURCE PAGE',
  trackDossier: 'TRACK DETAIL',
  dislike: 'DISLIKE',
  clearCache: 'CLEAR CACHE',
  remove: 'REMOVE',
  delete: 'DELETE',
  editMetadata: 'EDIT TAG',
  editTag: 'EDIT TAG',
  fileInfo: 'FILE INFO',
  fetchPicFromOnline: 'FETCH COVER',
  download_song: 'DOWNLOAD SONG',
  download_pic: 'DOWNLOAD COVER',
  new: 'NEW LIST',
  create: 'NEW LIST',
  rename: 'RENAME',
  edit: 'EDIT',
  sort: 'SORT TRACKS',
  duplicateMusic: 'DUPLICATES',
  local_file: 'ADD LOCAL FILE',
  sync: 'SYNC',
  export: 'EXPORT',
  import: 'IMPORT',
  selectFile: 'SELECT FILE',
  scan: 'SCAN FOLDER',
  block: 'EXCLUDE FOLDER',
  retry: 'RETRY',
  unsub: 'UNSUBSCRIBE',
  uncollect: 'UNCOLLECT',
  debugPlay: 'DEBUG MODE',
}

const GROUPS = [
  { key: 'play', cn: '播放控制', en: 'PLAYBACK' },
  { key: 'manage', cn: '整理', en: 'MANAGE' },
  { key: 'file', cn: '文件', en: 'FILE' },
  { key: 'dir', cn: '目录', en: 'DIR' },
  { key: 'list', cn: '列表', en: 'LIST' },
  { key: 'content', cn: '内容', en: 'CONTENT' },
  { key: 'sync', cn: '同步', en: 'SYNC' },
  { key: 'link', cn: '关联', en: 'LINK' },
  { key: 'state', cn: '状态', en: 'STATE' },
  { key: 'danger', cn: '危险', en: 'DANGER' },
] as const

type GroupKey = (typeof GROUPS)[number]['key']
type Cell = Menus[number]

const GROUP_OF: Record<string, GroupKey> = {
  playLater: 'play',
  play: 'play',
  playMv: 'play',
  download: 'manage',
  add: 'manage',
  move: 'manage',
  changePosition: 'manage',
  toggleSource: 'manage',
  copyName: 'manage',
  retry: 'manage',
  editMetadata: 'file',
  editTag: 'file',
  fileInfo: 'file',
  fetchPicFromOnline: 'file',
  download_song: 'file',
  download_pic: 'file',
  import: 'file',
  selectFile: 'file',
  scan: 'dir',
  block: 'dir',
  create: 'list',
  new: 'list',
  edit: 'list',
  rename: 'list',
  unsub: 'list',
  uncollect: 'list',
  sort: 'content',
  duplicateMusic: 'content',
  local_file: 'content',
  sync: 'sync',
  export: 'sync',
  artistDetail: 'link',
  albumDetail: 'link',
  similarSongs: 'link',
  musicSourceDetail: 'link',
  trackDossier: 'link',
  dislike: 'state',
  clearCache: 'state',
  debugPlay: 'state',
  remove: 'danger',
  delete: 'danger',
}

const DANGER_ACTIONS = new Set(['remove', 'delete'])
const MONO = 'monospace'
const ROW_H = 40
const TAB_H = 42
const TAB_PAD = 14
const MAX_VISIBLE_TABS = 5
const PAGE_DURATION = 180

interface MusicMeta extends MusicActionSheetMusic {
  source?: string
  type?: string
  quality?: string
  interval?: string | number
}

const isDanger = (action: string) => DANGER_ACTIONS.has(action)
const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n))

const groupMenus = (menus: Menus) => {
  const bucket = new Map<GroupKey, Cell[]>()
  for (const menu of menus) {
    const key = GROUP_OF[menu.action] ?? 'manage'
    const list = bucket.get(key)
    if (list) list.push(menu)
    else bucket.set(key, [menu])
  }
  return GROUPS.filter((group) => bucket.has(group.key)).map((group) => ({
    ...group,
    items: bucket.get(group.key) as Cell[],
  }))
}

const readText = (value: unknown) => {
  if (typeof value === 'string') return value.trim() || undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

const readDuration = (value: string | number | undefined) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return readText(value)
  const total = Math.max(0, Math.round(value))
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`
}

const VariantPanel = <M extends Menus>({
  menus,
  musicInfo,
  info,
  maxHeight,
  onPress,
  onHide,
}: Props<M>) => {
  const { ak, s } = useAk()

  const groups = useMemo(() => groupMenus(menus), [menus])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [stripWidth, setStripWidth] = useState(0)

  const active = groups.find((group) => group.key === activeKey) ?? groups[0]
  const activeId = active ? active.key : ''

  const fade = useSharedValue(1)
  const shift = useSharedValue(0)

  useEffect(() => {
    fade.value = 0
    shift.value = s(4)
    fade.value = withTiming(1, { duration: PAGE_DURATION, easing: Easing.out(Easing.quad) })
    shift.value = withTiming(0, { duration: PAGE_DURATION, easing: Easing.out(Easing.quad) })
  }, [activeId, s, fade, shift])

  const pageStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: shift.value }],
  }))

  const title = info?.title ?? musicInfo?.name ?? '--'

  const metaLine = useMemo(() => {
    const extra = musicInfo as MusicMeta | null | undefined
    const source = readText(extra?.source) ?? '--'
    const quality = readText(extra?.type) ?? readText(extra?.quality) ?? '--'
    const duration = readDuration(extra?.interval) ?? '--'
    return `来源 ${source} · 音质 ${quality} · 时长 ${duration}`
  }, [musicInfo])

  const tabWidth = useMemo(() => {
    const visible = Math.min(Math.max(groups.length, 1), MAX_VISIBLE_TABS)
    const base = stripWidth > 0 ? stripWidth - s(TAB_PAD) * 2 : s(340)
    return Math.max(s(68), Math.floor(base / visible))
  }, [groups.length, stripWidth, s])

  const bodyStyle = useMemo(() => {
    if (maxHeight == null) return undefined
    const chrome =
      s(MENU_TOKENS.gripH) +
      s(MENU_TOKENS.headH) +
      s(TAB_H) +
      s(MENU_TOKENS.bodyPadBottom)
    return { maxHeight: Math.max(s(ROW_H) * 2, maxHeight - chrome) }
  }, [maxHeight, s])

  const onStripLayout = (event: LayoutChangeEvent) => {
    setStripWidth(event.nativeEvent.layout.width)
  }

  const selectGroup = (key: string) => {
    if (key === activeId) return
    fade.value = 0
    shift.value = s(4)
    setActiveKey(key)
  }

  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 0,
        borderTopLeftRadius: s(MENU_TOKENS.radiusTop),
        borderTopRightRadius: s(MENU_TOKENS.radiusTop),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: ak.accentMuted,
        backgroundColor: ak.surface,
        overflow: 'hidden',
      }}
    >
      <PanelSheetBackground />
      <PanelHandle onDragClose={onHide} marginTop={s(MENU_TOKENS.gripH) - 4} marginBottom={0} />
      <View
        style={{
          minHeight: s(MENU_TOKENS.headH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(16),
          paddingVertical: s(8),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
        }}
      >
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
          <Text numberOfLines={1} size={15} style={{ fontWeight: '700', color: ak.fg }}>
            {title}
          </Text>
          <Text
            numberOfLines={1}
            size={10}
            style={{
              marginTop: s(3),
              fontFamily: MONO,
              letterSpacing: s(0.4),
              color: ak.fgMuted,
            }}
          >
            {metaLine}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="关闭操作卡片"
          accessibilityRole="button"
          hitSlop={10}
          onPress={onHide}
          style={{
            marginLeft: s(12),
            width: s(26),
            height: s(26),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ak.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="close" rawSize={s(11)} color={ak.fgMuted} />
        </TouchableOpacity>
      </View>
      <View
        onLayout={onStripLayout}
        style={{
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
        >
          <View style={{ flexDirection: 'row', paddingHorizontal: s(TAB_PAD) }}>
            {groups.map((group, index) => {
              const selected = group.key === activeId
              return (
                <Pressable
                  key={group.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${pad2(index + 1)} ${group.cn}`}
                  onPress={() => selectGroup(group.key)}
                  style={({ pressed }) => ({
                    width: tabWidth,
                    height: s(TAB_H),
                    justifyContent: 'center',
                    paddingHorizontal: s(6),
                    borderBottomWidth: s(2),
                    borderBottomColor: selected ? ak.accent : 'transparent',
                    backgroundColor: pressed ? ak.accentSubtle : 'transparent',
                  })}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text
                      numberOfLines={1}
                      size={8}
                      style={{
                        fontFamily: MONO,
                        letterSpacing: s(0.5),
                        color: selected ? ak.accent : ak.fgSubtle,
                      }}
                    >
                      {pad2(index + 1)}
                    </Text>
                    <Text
                      numberOfLines={1}
                      size={12}
                      style={{
                        marginLeft: s(4),
                        fontWeight: selected ? '700' : '500',
                        color: selected ? ak.fg : ak.fgMuted,
                      }}
                    >
                      {group.cn}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    size={6.5}
                    style={{
                      marginTop: s(2),
                      fontFamily: MONO,
                      letterSpacing: s(1),
                      color: selected ? ak.accent : ak.fgSubtle,
                    }}
                  >
                    {group.en}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </ScrollView>
      </View>
      <Animated.View style={[pageStyle, { flexShrink: 1 }]}>
        <ScrollView
          style={bodyStyle}
          contentContainerStyle={{ paddingBottom: s(MENU_TOKENS.bodyPadBottom) }}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {active
            ? active.items.map((menu, index) => {
                const danger = isDanger(menu.action)
                const color = danger ? ak.danger : ak.fg
                const overline = ACTION_EN[menu.action]
                return (
                  <Pressable
                    key={`${active.key}-${index}-${menu.action}`}
                    accessibilityRole="button"
                    accessibilityLabel={
                      typeof menu.label === 'string' ? menu.label : menu.action
                    }
                    accessibilityState={{ disabled: menu.disabled }}
                    onPress={
                      menu.disabled
                        ? undefined
                        : () => {
                            onPress(menu as M[number])
                            onHide()
                          }
                    }
                    style={({ pressed }) => ({
                      minHeight: s(ROW_H),
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingLeft: s(16),
                      paddingRight: s(16),
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: ak.borderSubtle,
                      backgroundColor: pressed && !menu.disabled ? ak.accentSubtle : 'transparent',
                      opacity: menu.disabled ? 0.45 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: s(2),
                        height: s(14),
                        backgroundColor: danger ? ak.danger : ak.fgSubtle,
                      }}
                    />
                    <Text
                      numberOfLines={1}
                      size={8.5}
                      style={{
                        width: s(18),
                        marginLeft: s(8),
                        fontFamily: MONO,
                        letterSpacing: s(0.5),
                        color: danger ? ak.danger : ak.fgSubtle,
                      }}
                    >
                      {pad2(index + 1)}
                    </Text>
                    <Text
                      numberOfLines={1}
                      size={9}
                      style={{
                        width: s(10),
                        marginLeft: s(4),
                        fontFamily: MONO,
                        color: danger ? ak.danger : ak.fgSubtle,
                      }}
                    >
                      {danger ? '!' : '›'}
                    </Text>
                    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, marginLeft: s(6) }}>
                      {typeof menu.label === 'string' ? (
                        <Text
                          numberOfLines={1}
                          size={13}
                          style={{ fontWeight: '500', color }}
                        >
                          {menu.label}
                        </Text>
                      ) : (
                        menu.label
                      )}
                    </View>
                    {overline ? (
                      <Text
                        numberOfLines={1}
                        size={6.5}
                        style={{
                          marginLeft: s(10),
                          textAlign: 'right',
                          fontFamily: MONO,
                          letterSpacing: s(1),
                          color: danger ? ak.danger : ak.fgSubtle,
                        }}
                      >
                        {overline}
                      </Text>
                    ) : null}
                  </Pressable>
                )
              })
            : null}
        </ScrollView>
      </Animated.View>
    </View>
  )
}

export default memo(VariantPanel) as typeof VariantPanel
