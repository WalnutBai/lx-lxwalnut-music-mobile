import { memo, useCallback, useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { safeChildren } from '@/utils/safeChildren'

import type { Menus } from '../../Menu'
import type { MusicActionSheetMusic } from '../../MusicActionSheetHeader'
import PanelSheetBackground from '../../PanelSheetBackground'
import { MENU_TOKENS } from '../menuTokens'

interface Props<M extends Menus = Menus> {
  menus: M
  musicInfo?: MusicActionSheetMusic | null
  info?: { title: string; subtitle?: string; image?: string } | null
  maxHeight?: number
  onPress: (menu: M[number]) => void
  onHide: () => void
}

type Ak = ReturnType<typeof useAk>['ak']
type Scale = ReturnType<typeof useAk>['s']
type Cell = Menus[number]
type BandItem = { menu: Cell; ordinal: number }

const TILE_SIDE = 104
const TILE_GAP = 10
const TILE_PAD = 10
const BAND_GAP = 18
const HEAD_W = 22
const HEAD_LETTER_MAX = 11
const COVER_ASPECT = 16 / 9

const SCRIM = ['rgba(0,0,0,0)', 'rgba(0,0,0,0.74)']
const SCRIM_TOP = ['rgba(0,0,0,0.42)', 'rgba(0,0,0,0)']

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

const GROUPS = [
  { key: 'play', en: 'PLAYBACK' },
  { key: 'manage', en: 'MANAGE' },
  { key: 'file', en: 'FILE' },
  { key: 'dir', en: 'DIR' },
  { key: 'list', en: 'LIST' },
  { key: 'content', en: 'CONTENT' },
  { key: 'sync', en: 'SYNC' },
  { key: 'link', en: 'LINK' },
  { key: 'state', en: 'STATE' },
  { key: 'danger', en: 'DANGER' },
] as const

type GroupKey = (typeof GROUPS)[number]['key']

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

const pad2 = (value: number) => (value < 10 ? `0${value}` : String(value))

const groupMenus = (menus: Menus) => {
  const bucket = new Map<GroupKey, Cell[]>()
  for (const menu of menus) {
    const key = GROUP_OF[menu.action] ?? 'manage'
    const list = bucket.get(key)
    if (list) list.push(menu)
    else bucket.set(key, [menu])
  }
  let ordinal = 0
  return GROUPS.filter((group) => bucket.has(group.key)).map((group) => ({
    key: group.key,
    en: group.en,
    items: (bucket.get(group.key) as Cell[]).map((menu) => {
      ordinal += 1
      return { menu, ordinal } as BandItem
    }),
  }))
}

const Tile = memo(
  ({
    item,
    wide,
    ak,
    s,
    onSelect,
  }: {
    item: BandItem
    wide: boolean
    ak: Ak
    s: Scale
    onSelect: (menu: Cell) => void
  }) => {
    const scale = useSharedValue(1)
    const scaleStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
    const { menu, ordinal } = item
    const danger = DANGER_ACTIONS.has(menu.action)
    const color = danger ? ak.danger : ak.fg
    const disabled = menu.disabled === true
    const svgIcon = ACTION_SVG_ICONS[menu.action]
    const icon = ACTION_ICONS[menu.action] ?? 'music_time'
    const overline = ACTION_EN[menu.action]
    const width = wide ? s(TILE_SIDE * 2 + TILE_GAP) : s(TILE_SIDE)

    return (
      <Pressable
        onPress={disabled ? undefined : () => onSelect(menu)}
        onPressIn={() => {
          scale.value = withTiming(0.97, { duration: 90 })
        }}
        onPressOut={() => {
          scale.value = withTiming(1, { duration: 140 })
        }}
        accessibilityRole="button"
        accessibilityLabel={typeof menu.label === 'string' ? menu.label : menu.action}
        accessibilityState={{ disabled }}
        style={{ width, height: s(TILE_SIDE) }}
      >
        <Animated.View
          style={[
            {
              flex: 1,
              padding: s(TILE_PAD),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: danger ? ak.danger : ak.borderSubtle,
              backgroundColor: danger ? 'transparent' : ak.tile,
              opacity: disabled ? 0.45 : 1,
            },
            scaleStyle,
          ]}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
            }}
          >
            <View
              style={{
                width: s(MENU_TOKENS.iconBox),
                height: s(MENU_TOKENS.iconBox),
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: danger ? ak.danger : ak.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {svgIcon ? (
                <SvgIcon name={svgIcon} rawSize={s(13)} color={color} />
              ) : (
                <Icon name={icon} rawSize={s(13)} color={color} />
              )}
            </View>
            <Text size={7} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
              {pad2(ordinal)}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <View style={{ alignItems: 'flex-end' }}>
            {typeof menu.label === 'string' ? (
              <Text
                size={11}
                color={color}
                numberOfLines={2}
                style={{ textAlign: 'right', fontWeight: '700' }}
              >
                {menu.label}
              </Text>
            ) : (
              <View style={{ alignItems: 'flex-end' }}>{safeChildren(menu.label)}</View>
            )}
            {overline ? (
              <Text
                size={6.5}
                color={danger ? ak.danger : ak.fgSubtle}
                numberOfLines={1}
                style={{ fontFamily: 'monospace', letterSpacing: s(1), marginTop: s(2) }}
              >
                {overline}
              </Text>
            ) : null}
          </View>
        </Animated.View>
      </Pressable>
    )
  }
)

const Band = memo(
  ({
    index,
    label,
    items,
    ak,
    s,
    onSelect,
  }: {
    index: number
    label: string
    items: BandItem[]
    ak: Ak
    s: Scale
    onSelect: (menu: Cell) => void
  }) => {
    const side = s(TILE_SIDE)
    const unit = Math.max(1, Math.floor((side - s(20)) / label.length))
    const letterSize = Math.min(s(HEAD_LETTER_MAX), unit)

    return (
      <View style={{ marginTop: s(BAND_GAP), flexDirection: 'row' }}>
        <View style={{ width: s(HEAD_W), height: side, alignItems: 'center' }}>
          <View style={{ width: s(14), height: s(3), backgroundColor: ak.fg }} />
          <Text size={7.5} color={ak.fgMuted} style={{ fontFamily: 'monospace', marginTop: s(4) }}>
            {pad2(index)}
          </Text>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {label.split('').map((char, charIndex) => (
              <View
                key={`${label}-${charIndex}`}
                style={{ height: unit, justifyContent: 'center' }}
              >
                <Text
                  size={letterSize}
                  color={ak.fgMuted}
                  style={{ fontFamily: 'monospace', fontWeight: '700' }}
                >
                  {char}
                </Text>
              </View>
            ))}
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{
            paddingLeft: s(6),
            paddingRight: s(MENU_TOKENS.cellPadX),
            gap: s(TILE_GAP),
          }}
        >
          {items.map((item) => (
            <Tile
              key={`${item.menu.action}-${item.ordinal}`}
              item={item}
              wide={items.length === 1}
              ak={ak}
              s={s}
              onSelect={onSelect}
            />
          ))}
        </ScrollView>
      </View>
    )
  }
)

const VariantTiles = <M extends Menus>({
  menus,
  musicInfo,
  info,
  maxHeight,
  onPress,
  onHide,
}: Props<M>) => {
  const { ak, s } = useAk()

  const groups = useMemo(() => groupMenus(menus), [menus])

  const onSelect = useCallback(
    (menu: Cell) => {
      onPress(menu as M[number])
      onHide()
    },
    [onPress, onHide]
  )

  const title = info?.title ?? musicInfo?.name
  const image = info?.image ?? musicInfo?.meta?.picUrl
  const subtitle =
    info?.subtitle ?? [musicInfo?.singer, musicInfo?.meta?.albumName].filter(Boolean).join(' · ')

  // On-image text always takes the light end of the inverse pair, so it stays
  // legible over the black scrim in either theme.
  const onScrim = ak.isDark ? ak.inverseBg : ak.inverseFg
  const headTextColor = image ? onScrim : ak.fg

  const listStyle = useMemo(() => {
    if (maxHeight == null) return undefined
    return { maxHeight: Math.max(0, maxHeight - s(MENU_TOKENS.gripH) - s(8)) }
  }, [maxHeight, s])

  return (
    <View
      style={{
        flex: 1,
        borderTopLeftRadius: s(MENU_TOKENS.radiusTop),
        borderTopRightRadius: s(MENU_TOKENS.radiusTop),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: ak.accentMuted,
        overflow: 'hidden',
        backgroundColor: ak.surface,
      }}
    >
      <PanelSheetBackground />
      <View
        style={{ height: s(MENU_TOKENS.gripH), alignItems: 'center', justifyContent: 'center' }}
      >
        <View style={{ width: s(30), height: s(3), backgroundColor: ak.fgSubtle, opacity: 0.7 }} />
      </View>
      <ScrollView
        style={[listStyle, { flexShrink: 1 }]}
        contentContainerStyle={{ paddingBottom: s(MENU_TOKENS.bodyPadBottom) }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            { width: '100%', overflow: 'hidden', backgroundColor: ak.tile },
            image ? { aspectRatio: COVER_ASPECT } : { height: s(MENU_TOKENS.headH) },
          ]}
        >
          {image ? (
            <Image
              url={image}
              style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
            />
          ) : null}
          {image ? (
            <LinearGradient colors={SCRIM} style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          {image ? (
            <LinearGradient
              colors={SCRIM_TOP}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: 0,
                height: s(46),
              }}
              pointerEvents="none"
            />
          ) : null}
          <View
            style={{
              position: 'absolute',
              left: s(MENU_TOKENS.cellPadX),
              right: s(46),
              bottom: s(12),
            }}
          >
            {title ? (
              <Text size={18} color={headTextColor} numberOfLines={1} style={{ fontWeight: '800' }}>
                {title}
              </Text>
            ) : null}
            {subtitle ? (
              <Text
                size={11}
                color={headTextColor}
                numberOfLines={1}
                style={{ opacity: 0.72, marginTop: s(3) }}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="close"
            accessibilityRole="button"
            hitSlop={10}
            onPress={onHide}
            style={{
              position: 'absolute',
              top: s(10),
              right: s(10),
              width: s(24),
              height: s(24),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: ak.inverseBg,
            }}
          >
            <Icon name="close" rawSize={s(12)} color={ak.inverseFg} />
          </Pressable>
        </View>
        <View style={{ paddingLeft: s(MENU_TOKENS.cellPadX) }}>
          {groups.map((group, groupIndex) => (
            <Band
              key={group.key}
              index={groupIndex + 1}
              label={group.en}
              items={group.items}
              ak={ak}
              s={s}
              onSelect={onSelect}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

export default memo(VariantTiles) as typeof VariantTiles
