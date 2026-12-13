import { memo, useMemo, type ReactNode } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from './Icon'
import PanelSheetBackground from './PanelSheetBackground'
import PanelHandle from './PanelHandle'

import Text from './Text'
import MusicActionSheetHeader, { type MusicActionSheetMusic } from './MusicActionSheetHeader'
import MenuGrid from './menu/MenuGrid'
import MenuCell from './menu/MenuCell'
import MenuSectionLabel from './menu/MenuSectionLabel'
import { MENU_TOKENS, useMenuMetrics } from './menu/menuTokens'

import type { Menus } from './Menu'

interface Props<M extends Menus = Menus> {
  menus: M
  musicInfo?: MusicActionSheetMusic | null
  info?: { title: string; subtitle?: string; image?: string } | null
  maxHeight?: number
  onPress: (menu: M[number]) => void
  onHide: () => void
}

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
const WIDE_ACTIONS = new Set<string>(['playbackIdentity'])

const isDanger = (action: string) => DANGER_ACTIONS.has(action)
const isWide = (action: string) => DANGER_ACTIONS.has(action) || WIDE_ACTIONS.has(action)

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n))

const countRows = (items: Cell[]): number => {
  let rows = 0
  let half = 0
  for (const item of items) {
    if (isWide(item.action)) {
      if (half > 0) {
        rows++
        half = 0
      }
      rows++
      continue
    }
    half++
    if (half === 2) {
      rows++
      half = 0
    }
  }
  if (half > 0) rows++
  return rows
}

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

export const estimateSheetHeight = (menus: Menus, s: (v: number) => number) => {
  let body = 0
  for (const group of groupMenus(menus)) {
    body += s(MENU_TOKENS.sectionH) + countRows(group.items) * s(MENU_TOKENS.cellH)
  }
  return (
    s(MENU_TOKENS.gripH) +
    s(MENU_TOKENS.headH) +
    StyleSheet.hairlineWidth +
    body +
    s(MENU_TOKENS.bodyPadBottom)
  )
}

const MusicActionSheet = <M extends Menus>({
  menus,
  musicInfo,
  info,
  maxHeight,
  onPress,
  onHide,
}: Props<M>) => {
  const { ak, s } = useMenuMetrics()

  const groups = useMemo(() => groupMenus(menus), [menus])

  const { nodes, sticky } = useMemo(() => {
    const list: ReactNode[] = []
    const indices: number[] = []
    groups.forEach((group, index) => {
      indices.push(list.length)
      list.push(
        <MenuSectionLabel
          key={`label-${group.key}`}
          index={index + 1}
          label={group.cn}
          labelEn={group.en}
          count={group.items.length}
        />
      )
      list.push(
        <MenuGrid key={`grid-${group.key}`}>
          {group.items.map((menu) => (
            <MenuCell
              key={menu.action}
              label={menu.label}
              overline={ACTION_EN[menu.action]}
              icon={ACTION_ICONS[menu.action] ?? 'music_time'}
              svgIcon={ACTION_SVG_ICONS[menu.action]}
              danger={isDanger(menu.action)}
              full={isWide(menu.action)}
              disabled={menu.disabled}
              trailing={
                isWide(menu.action) ? (isDanger(menu.action) ? 'DANGER' : 'ID') : undefined
              }
              accessibilityLabel={typeof menu.label === 'string' ? menu.label : menu.action}
              onPress={() => {
                onPress(menu as M[number])
                onHide()
              }}
            />
          ))}
        </MenuGrid>
      )
    })
    return { nodes: list, sticky: indices }
  }, [groups, onPress, onHide])

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          borderTopLeftRadius: s(MENU_TOKENS.radiusTop),
          borderTopRightRadius: s(MENU_TOKENS.radiusTop),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: ak.accentMuted,
          overflow: 'hidden',
        },
        grip: { height: s(MENU_TOKENS.gripH), alignItems: 'center', justifyContent: 'center' },
        gripBar: { width: s(30), height: s(3), backgroundColor: ak.fgSubtle, opacity: 0.7 },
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
        mono: { fontFamily: 'monospace' },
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
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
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
          stickyHeaderIndices={sticky}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {nodes}
        </ScrollView>
      </View>
    </View>
  )
}

export default memo(MusicActionSheet) as typeof MusicActionSheet
