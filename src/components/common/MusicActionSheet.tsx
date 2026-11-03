import { memo } from 'react'
import { ImageBackground, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { defaultHeaders } from '@/components/common/Image'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { Icon } from './Icon'
import { SvgIcon } from './SvgIcon'

import Text from './Text'
import MusicActionSheetHeader, { type MusicActionSheetMusic } from './MusicActionSheetHeader'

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
  remove: 'remove',
  playMv: 'play',
  fileInfo: 'music_time',
  create: 'add-music',
  new: 'add-music',
  edit: 'edit',
  rename: 'edit',
  sort: 'list-order',
  duplicateMusic: 'add-music',
  local_file: 'add_folder',
  sync: 'music_time',
  import: 'download-2',
  export: 'share',
  delete: 'remove',
  fetchPicFromOnline: 'album',
  playbackIdentity: 'music_time',
}
const ACTION_SVG_ICONS: Record<string, string> = {
  playLater: 'action-play-later',
  toggleSource: 'platform-switch',
  editMetadata: 'action-edit-metadata',
  fileInfo: 'action-file-info',
  musicSourceDetail: 'action-song-detail',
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
  playbackIdentity: 'action-file-info',
}

const MusicActionSheet = <M extends Menus>({
  menus,
  musicInfo,
  info,
  maxHeight,
  onPress,
  onHide,
}: Props<M>) => {
  const theme = useTheme()
  const surface = useSurface()
  const { width, height } = useWindowSize()
  const isLandscape = width > height
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  // 模糊度 / 不透明度只认主题里的 `bg-blur` / `bg-opacity`（设置页那两根滑杆已删除）

  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  // 与侧栏同款：模糊度 / 不透明度取主题值，图源 = 封面/自定义图 → 主题壁纸
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  const maxListHeight = maxHeight == null ? undefined : Math.max(0, maxHeight - 22 - 84)
  const menuRows = Math.ceil(menus.length / (isLandscape ? 2 : 1))
  const contentHeight = 36 + menuRows * 52
  const listScrollStyle =
    maxListHeight != null && contentHeight > maxListHeight
      ? { maxHeight: maxListHeight }
      : undefined

  return (
    <View
      style={[
        styles.container,
        /*
          2026-11-03 用户最终口径：「和侧栏**同样的效果**」—— 侧栏不只是实色底，
          它还有**背景图**（按主题的模糊度 / 透明度画）。这里照抄侧栏那三层：
            根底 → 页面底 → 背景图（opacity = 透明度，blur = 模糊度）
        */
        { backgroundColor: theme['c-root-background'] },
      ]}
    >
      {/* 页面底那层（与 DrawerNav 同序同色） */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
      />
      {/* 背景图：整层按透明度压，模糊跟着主题走 */}
      {bgSource ? (
        <ImageBackground
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: picOpacity / 100 }]}
          source={bgSource}
          resizeMode="cover"
          blurRadius={blur}
        />
      ) : null}
      <View style={styles.content}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <MusicActionSheetHeader musicInfo={musicInfo} info={info} />
          <TouchableOpacity
            accessibilityLabel="关闭操作卡片"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onHide}
            style={styles.close}
          >
            <Icon name="close" size={20} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={listScrollStyle}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {menus.map((menu) => (
            <TouchableOpacity
              key={menu.action}
              accessibilityLabel={typeof menu.label === 'string' ? menu.label : menu.action}
              accessibilityRole="button"
              disabled={menu.disabled}
              onPress={() => {
                onPress(menu)
                onHide()
              }}
              style={[
                styles.item,
                isLandscape && styles.landscapeItem,
                { borderBottomColor: theme['c-border-background'] },
                menu.disabled && styles.disabled,
              ]}
            >
              <View style={[styles.iconWrap, { backgroundColor: theme['c-primary-background'] }]}>
                {ACTION_SVG_ICONS[menu.action] ? (
                  <SvgIcon
                    name={ACTION_SVG_ICONS[menu.action]}
                    size={19}
                    color={theme['c-primary-font']}
                  />
                ) : (
                  <Icon
                    name={ACTION_ICONS[menu.action] || 'music_time'}
                    size={19}
                    color={theme['c-primary-font']}
                  />
                )}
              </View>
              <Text numberOfLines={1} style={styles.label} size={15}>
                {menu.label}
              </Text>
              <Icon name="chevron-right" size={14} color={theme['c-font-label']} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    // 与上游 `panelBase` 的 `borderTopLeftRadius: rpx(28)`（≈14dp）对齐
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },
  background: { ...StyleSheet.absoluteFillObject },
  backgroundOverlay: { ...StyleSheet.absoluteFillObject },
  content: { flex: 1 },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginTop: 10,
    marginBottom: 8,
    backgroundColor: '#a8a8a8',
  },
  header: {
    minHeight: 84,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  close: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  list: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 28,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  item: {
    width: '100%',
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  landscapeItem: {
    width: '50%',
    paddingHorizontal: 8,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  label: {
    flex: 1,
  },
  disabled: {
    opacity: 0.4,
  },
})

export default memo(MusicActionSheet) as typeof MusicActionSheet
