import { memo } from 'react'
import { ImageBackground, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { Icon } from './Icon'
import { SvgIcon } from './SvgIcon'
import { defaultHeaders } from './Image'
import Text from './Text'
import MusicActionSheetHeader, { type MusicActionSheetMusic } from './MusicActionSheetHeader'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'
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
  pushToXiaomi: 'play-outline',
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
  pushToXiaomi: 'speaker',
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
  const { width, height } = useWindowSize()
  const isLandscape = width > height
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  const picOpacity = useSettingValue('theme.picOpacity')
  const blur = useSettingValue('theme.blur')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  // 模糊渐变模式：当背景风格为 trueGaussianGradient 且有动态封面时启用
  const useGradient = bgStyle === 'trueGaussianGradient' && dynamicBgGlobal && typeof dynamicPic === 'string'

  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  const isUserBackground = Boolean(pic) || theme.isCustom
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  // 「主题模糊渐变」：同一条渐变链、图源换成当前主题背景图（与「动态背景应用到全局」互斥）
  const themeGradientPic = useThemeGradientBg()
  const hasBg = Boolean(bgSource) || useGradient || !!themeGradientPic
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
        { backgroundColor: hasBg ? 'transparent' : theme['c-content-background'] },
      ]}
    >
      {hasBg && useGradient && typeof dynamicPic === 'string' ? (
        <View style={styles.background}>
          <GradientBackground instanceId="music-action-sheet" pic={dynamicPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
        </View>
      ) : hasBg && themeGradientPic ? (
        <View style={styles.background}>
          <GradientBackground instanceId="music-action-sheet" pic={themeGradientPic} blur={blur} trueGaussian forceRenderScript={forceRenderScript} />
        </View>
      ) : hasBg && bgSource ? (
        <ImageBackground
          style={styles.background}
          source={bgSource}
          resizeMode="cover"
          blurRadius={blur}
        >
          <View
            style={[
              styles.backgroundOverlay,
              {
                backgroundColor: isUserBackground
                  ? theme['c-content-background']
                  : theme['c-main-background'],
                opacity: isUserBackground ? picOpacity / 100 : 1,
              },
            ]}
          />
        </ImageBackground>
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
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
    elevation: 8,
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
