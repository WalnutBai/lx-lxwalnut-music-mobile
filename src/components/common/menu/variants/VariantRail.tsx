import { memo, useMemo, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { safeChildren } from '@/utils/safeChildren'
import MusicActionSheetHeader, { type MusicActionSheetMusic } from '../../MusicActionSheetHeader'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import type { Menus } from '../../Menu'
import { MENU_TOKENS } from '../menuTokens'

interface Props<M extends Menus = Menus> {
  menus: M
  musicInfo?: MusicActionSheetMusic | null
  info?: { title: string; subtitle?: string; image?: string } | null
  maxHeight?: number
  onPress: (menu: M[number]) => void
  onHide: () => void
}

const GUTTER_W = 28
const RAIL_W = 24
const RAIL_LINE = 1
const RAIL_DOT = 6
const GROUP_HEAD_H = 24

const ACTION_ICONS: Record<string, string> = {
  playLater: 'nextMusic',
  download: 'download-2',
  add: 'add-music',
  move: 'add_folder',
  editMetadata: 'edit',
  changePosition: 'list-order',
  toggleSource: 'music_time',
  copyName: 'share',
  musicSourceDetail: 'music_time',
  artistDetail: 'music_time',
  albumDetail: 'album',
  similarSongs: 'music_time',
  dislike: 'remove',
  clearCache: 'remove',
  remove: 'trash-outline',
  playMv: 'play',
  fileInfo: 'music_time',
  create: 'add-music',
  new: 'add-music',
  edit: 'edit',
  rename: 'edit',
  sort: 'sort-outline',
  duplicateMusic: 'add-music',
  local_file: 'add_folder',
  sync: 'music_time',
  import: 'download-2',
  export: 'share',
  delete: 'trash-outline',
  fetchPicFromOnline: 'album',
  retry: 'music_time',
  scan: 'add_folder',
  block: 'add_folder',
}

const ACTION_SVG_ICONS: Record<string, string> = {
  playLater: 'action-play-later',
  toggleSource: 'platform-switch',
  editMetadata: 'action-edit-metadata',
  fileInfo: 'action-file-info',
  musicSourceDetail: 'action-song-detail',
  trackDossier: 'action-song-detail',
  artistDetail: 'artist',
  albumDetail: 'album-disc',
  similarSongs: 'action-similar',
  dislike: 'action-dislike',
  clearCache: 'action-clear-cache',
  rename: 'action-rename',
  duplicateMusic: 'action-deduplicate',
  sync: 'action-sync',
  import: 'action-import',
  remove: 'action-remove',
  fetchPicFromOnline: 'album-disc',
  move: 'folder',
  local_file: 'folder',
  edit: 'action-edit-metadata',
  scan: 'folder',
  block: 'folder',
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

const RAIL_GROUPS = [
  { key: 'manage', en: 'MANAGE' },
  { key: 'link', en: 'LINK' },
  { key: 'state', en: 'STATE' },
] as const

type RailGroupKey = (typeof RAIL_GROUPS)[number]['key']
type Cell = Menus[number]

const RAIL_GROUP_OF: Record<string, RailGroupKey> = {
  playLater: 'manage',
  play: 'manage',
  playMv: 'manage',
  download: 'manage',
  add: 'manage',
  move: 'manage',
  changePosition: 'manage',
  toggleSource: 'manage',
  copyName: 'manage',
  retry: 'manage',
  create: 'manage',
  new: 'manage',
  edit: 'manage',
  rename: 'manage',
  unsub: 'manage',
  uncollect: 'manage',
  sort: 'manage',
  duplicateMusic: 'manage',
  local_file: 'manage',
  editMetadata: 'manage',
  editTag: 'manage',
  fileInfo: 'manage',
  fetchPicFromOnline: 'manage',
  download_song: 'manage',
  download_pic: 'manage',
  import: 'manage',
  selectFile: 'manage',
  scan: 'manage',
  block: 'manage',
  sync: 'manage',
  export: 'manage',
  artistDetail: 'link',
  albumDetail: 'link',
  similarSongs: 'link',
  musicSourceDetail: 'link',
  trackDossier: 'link',
  dislike: 'state',
  clearCache: 'state',
  debugPlay: 'state',
  remove: 'state',
  delete: 'state',
}

const DANGER_ACTIONS = new Set(['remove', 'delete'])

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n))

const groupMenus = (menus: Menus) => {
  const bucket = new Map<RailGroupKey, Cell[]>()
  for (const menu of menus) {
    const key = RAIL_GROUP_OF[menu.action] ?? 'manage'
    const list = bucket.get(key)
    if (list) list.push(menu)
    else bucket.set(key, [menu])
  }
  return RAIL_GROUPS.filter((group) => bucket.has(group.key)).map((group) => ({
    ...group,
    items: bucket.get(group.key) as Cell[],
  }))
}

export const estimateRailHeight = (menus: Menus, s: (v: number) => number) => {
  let body = 0
  for (const group of groupMenus(menus)) {
    body += s(GROUP_HEAD_H) + group.items.length * s(MENU_TOKENS.cellH)
  }
  return (
    s(MENU_TOKENS.gripH) +
    s(MENU_TOKENS.headH) +
    StyleSheet.hairlineWidth +
    body +
    s(MENU_TOKENS.bodyPadBottom)
  )
}

const RailGroupHeader = memo(({ index, label }: { index: number; label: string }) => {
  const { ak, s } = useAk()

  return (
    <View
      accessibilityRole="header"
      style={{ height: s(GROUP_HEAD_H), flexDirection: 'row', alignItems: 'center' }}
    >
      <View style={{ width: s(GUTTER_W), paddingRight: s(8), alignItems: 'flex-end' }}>
        <Text
          size={8.5}
          color={ak.accent}
          style={{ fontFamily: 'monospace', fontWeight: '700' }}
        >
          {pad2(index)}
        </Text>
      </View>
      <View style={{ width: s(RAIL_W) }} />
      <Text
        size={7.5}
        color={ak.fgMuted}
        numberOfLines={1}
        style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(1.3) }}
      >
        {label}
      </Text>
      <View
        style={{
          flex: 1,
          height: StyleSheet.hairlineWidth,
          marginLeft: s(8),
          marginRight: s(16),
          backgroundColor: ak.borderSubtle,
        }}
      />
    </View>
  )
})

interface RailRowProps {
  label: ReactNode
  action: string
  overline: string
  icon?: string
  svgIcon?: string
  danger?: boolean
  disabled?: boolean
  onPress: () => void
}

const RailRow = memo(
  ({
    label,
    action,
    overline,
    icon,
    svgIcon,
    danger = false,
    disabled = false,
    onPress,
  }: RailRowProps) => {
    const { ak, s } = useAk()
    const press = useSharedValue(0)
    const tintStyle = useAnimatedStyle(() => ({ opacity: press.value }))
    const dotStyle = useAnimatedStyle(() => ({
      transform: [{ scale: 1 + press.value * 0.35 }],
    }))
    const color = danger ? ak.danger : ak.fg
    const subColor = danger ? ak.danger : ak.fgSubtle

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={typeof label === 'string' ? label : action}
        accessibilityState={{ disabled }}
        onPress={disabled ? undefined : onPress}
        onPressIn={
          disabled
            ? undefined
            : () => {
                press.value = withTiming(1, { duration: 90 })
              }
        }
        onPressOut={
          disabled
            ? undefined
            : () => {
                press.value = withTiming(0, { duration: 160 })
              }
        }
        style={{
          height: s(MENU_TOKENS.cellH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingRight: s(14),
          opacity: disabled ? 0.4 : 1,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: ak.surface2 }, tintStyle]}
        />
        <View style={{ width: s(GUTTER_W) }} />
        <View
          style={{
            width: s(RAIL_W),
            height: '100%',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Animated.View
            style={[
              dotStyle,
              {
                width: s(RAIL_DOT),
                height: s(RAIL_DOT),
                borderRadius: s(RAIL_DOT / 2),
                backgroundColor: danger ? ak.danger : ak.fgSubtle,
              },
            ]}
          />
        </View>
        <View
          style={{
            width: s(MENU_TOKENS.iconBox),
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: s(10),
          }}
        >
          {svgIcon ? (
            <SvgIcon name={svgIcon} rawSize={s(15)} color={color} />
          ) : icon ? (
            <Icon name={icon} rawSize={s(15)} color={color} />
          ) : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
          {typeof label === 'string' ? (
            <Text size={13} color={color} numberOfLines={1} style={{ fontWeight: '500' }}>
              {label}
            </Text>
          ) : (
            safeChildren(label)
          )}
        </View>
        <Text
          size={7}
          color={subColor}
          numberOfLines={1}
          style={{
            marginLeft: s(8),
            maxWidth: '42%',
            fontFamily: 'monospace',
            letterSpacing: s(1),
          }}
        >
          {overline}
        </Text>
        <View
          style={{
            width: s(2),
            height: danger ? s(16) : 0,
            marginLeft: s(8),
            backgroundColor: danger ? ak.danger : 'transparent',
          }}
        />
      </Pressable>
    )
  }
)

const VariantRail = <M extends Menus>({
  menus,
  musicInfo,
  info,
  maxHeight,
  onPress,
  onHide,
}: Props<M>) => {
  const { ak, s } = useAk()

  const groups = useMemo(() => groupMenus(menus), [menus])

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          borderTopLeftRadius: s(MENU_TOKENS.radiusTop),
          borderTopRightRadius: s(MENU_TOKENS.radiusTop),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: ak.borderSubtle,
          overflow: 'hidden',
        },
        shell: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
        head: {
          height: s(MENU_TOKENS.headH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
        },
        close: {
          width: s(20),
          height: s(20),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          alignItems: 'center',
          justifyContent: 'center',
          marginLeft: s(8),
        },
        rail: {
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: s(RAIL_LINE),
          backgroundColor: ak.border,
        },
      }),
    [ak, s]
  )

  const listStyle = useMemo(() => {
    if (maxHeight == null) return undefined
    const limit = Math.max(0, maxHeight - s(MENU_TOKENS.gripH) - s(MENU_TOKENS.headH) - s(8))
    return { maxHeight: limit }
  }, [maxHeight, s])

  return (
    <View style={[styles.container, { backgroundColor: ak.surface }]}>
      <PanelSheetBackground />
      <View style={styles.shell}>
        <PanelHandle onDragClose={onHide} marginTop={s(MENU_TOKENS.gripH) - 4} marginBottom={0} />
        <View style={styles.head}>
          <MusicActionSheetHeader musicInfo={musicInfo} info={info} />
          <TouchableOpacity
            accessibilityLabel="关闭操作卡片"
            accessibilityRole="button"
            hitSlop={10}
            onPress={onHide}
            style={styles.close}
          >
            <Icon name="close" rawSize={s(12)} color={ak.fgMuted} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={[listStyle, { flexShrink: 1 }]}
          contentContainerStyle={{ paddingBottom: s(MENU_TOKENS.bodyPadBottom) }}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {groups.map((group, index) => (
            <View key={group.key}>
              <RailGroupHeader index={index + 1} label={group.en} />
              <View style={{ position: 'relative' }}>
                <View
                  pointerEvents="none"
                  style={[
                    styles.rail,
                    { left: s(GUTTER_W + RAIL_W / 2) - s(RAIL_LINE) / 2 },
                  ]}
                />
                {group.items.map((menu) => (
                  <RailRow
                    key={menu.action}
                    label={menu.label}
                    action={menu.action}
                    overline={
                      ACTION_EN[menu.action] ?? menu.action.replace(/[_-]/g, ' ').toUpperCase()
                    }
                    icon={ACTION_ICONS[menu.action] ?? 'music_time'}
                    svgIcon={ACTION_SVG_ICONS[menu.action]}
                    danger={DANGER_ACTIONS.has(menu.action)}
                    disabled={menu.disabled}
                    onPress={() => {
                      onPress(menu as M[number])
                      onHide()
                    }}
                  />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  )
}

export default memo(VariantRail) as typeof VariantRail
