import { memo, useMemo } from 'react'
import { ScrollView, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import type { MusicActionSheetMusic } from '../../MusicActionSheetHeader'
import type { Menus } from '../../Menu'
import { SHEET, SheetCard, SheetFrame, SheetRow, useSheetPalette } from '../sheetKit'

interface Props<M extends Menus = Menus> {
  menus: M
  musicInfo?: MusicActionSheetMusic | null
  info?: { title: string; subtitle?: string; image?: string } | null
  maxHeight?: number
  onPress: (menu: M[number]) => void
  onHide: () => void
}

const HEAD_H = 84

const ACTION_ICONS: Record<string, string> = {
  playLater: 'nextMusic',
  play: 'play',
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
  delete: 'trash-outline',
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

const DANGER_ACTIONS = new Set(['remove', 'delete'])

export const estimatePlainHeight = (menus: Menus, s: (v: number) => number) =>
  s(SHEET.gripH) +
  s(SHEET.titleH) +
  s(SHEET.cardGap) +
  s(HEAD_H) +
  s(SHEET.cardGap) +
  menus.length * s(SHEET.rowH) +
  s(SHEET.padBottom)

const InfoCard = ({
  title,
  subtitle,
  album,
  cover,
}: {
  title?: string
  subtitle?: string
  album?: string
  cover?: string
}) => {
  const { s, palette } = useSheetPalette()

  return (
    <SheetCard>
      <View
        style={{
          minHeight: s(HEAD_H),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(12),
        }}
      >
        <View
          style={{
            width: s(56),
            height: s(56),
            borderRadius: s(10),
            overflow: 'hidden',
            backgroundColor: palette.card,
          }}
        >
          <Image url={cover} style={{ width: '100%', height: '100%' }} />
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, marginLeft: s(12) }}>
          <Text size={15} color={palette.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
            {title ?? ''}
          </Text>
          {subtitle ? (
            <Text
              size={12.5}
              color={palette.fg2}
              numberOfLines={1}
              style={{ marginTop: s(3) }}
            >
              {subtitle}
            </Text>
          ) : null}
          {album ? (
            <Text size={12} color={palette.fg2} numberOfLines={1} style={{ marginTop: s(2) }}>
              {album}
            </Text>
          ) : null}
        </View>
      </View>
    </SheetCard>
  )
}

const VariantPlain = <M extends Menus>({
  menus,
  musicInfo,
  info,
  onPress,
  onHide,
}: Props<M>) => {
  const { s, palette } = useSheetPalette()

  const title = info?.title ?? musicInfo?.name
  const subtitle = info?.subtitle ?? musicInfo?.singer
  const album = musicInfo?.meta?.albumName
  const cover = info?.image ?? musicInfo?.meta?.picUrl

  const rows = useMemo(
    () =>
      menus.map((menu) => (
        <SheetRow
          key={menu.action}
          label={typeof menu.label === 'string' ? menu.label : menu.action}
          danger={DANGER_ACTIONS.has(menu.action)}
          disabled={menu.disabled}
          icon={
            ACTION_SVG_ICONS[menu.action] ? (
              <SvgIcon
                name={ACTION_SVG_ICONS[menu.action]}
                rawSize={s(18)}
                color={DANGER_ACTIONS.has(menu.action) ? palette.danger : palette.fg2}
              />
            ) : (
              <Icon
                name={ACTION_ICONS[menu.action] ?? 'music_time'}
                rawSize={s(18)}
                color={DANGER_ACTIONS.has(menu.action) ? palette.danger : palette.fg2}
              />
            )
          }
          onPress={() => {
            onPress(menu as M[number])
            onHide()
          }}
        />
      )),
    [menus, onPress, onHide, s, palette]
  )

  return (
    <SheetFrame title="更多操作" onDragClose={onHide} fill>
      <View style={{ marginTop: s(SHEET.cardGap) }}>
        <InfoCard title={title} subtitle={subtitle} album={album} cover={cover} />
      </View>
      <ScrollView
        style={{ flexGrow: 0, flexShrink: 1, marginTop: s(SHEET.cardGap) }}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <SheetCard>{rows}</SheetCard>
      </ScrollView>
    </SheetFrame>
  )
}

export default memo(VariantPlain) as typeof VariantPlain
