import { StyleSheet, View, TouchableOpacity } from 'react-native'
import { useSurface, useTheme } from '@/store/theme/hook'
import {
  useNavActiveId,
  useStatusbarHeight,
  usePlaylistTitle,
  useSettingDetailTitle,
  useHideHomeHeader,
} from '@/store/common/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'
import { useSettingValue } from '@/store/setting/hook'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'
import { type InitState as CommonState } from '@/store/common/state'
import SearchTypeSelector from '@/screens/Home/Views/Search/SearchTypeSelector'
import GlobalSearch from '@/components/GlobalSearch'
import React from 'react'
import { requestSettingDetailBack } from '@/core/common'
import { backToEntityNav, TOOL_NAV_IDS } from './v3BackNav'
import { useHeaderActions, useHeaderCenter } from './headerActions'

const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}

const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

const useNavTitle = (id: CommonState['navActiveId']) => {
  const t = useI18n()
  if (id === 'nav_webdav' || id === 'nav_onedrive') return t('nav_drive')
  if (id === 'nav_love') return '首页'
  if (id === 'nav_top') return '榜单'
  if (id === 'nav_plaza_songlist') return '歌单'
  return t(id)
}

/**
 * @param onBack 显式返回。用于「工具页覆盖层」（`ToolOverlay`）：
 *   那种场景下页面不在 pager 里，`backToEntityNav()` 不会关掉覆盖层，必须由宿主告诉它怎么退。
 *   设置子页仍然优先退子页（`isSettingDetail` 分支在前）。
 */
const LeftHeader = ({
  navId,
  onBack,
}: {
  navId: CommonState['navActiveId']
  onBack?: () => void
}) => {
  const theme = useTheme()
  const surface = useSurface()
  const id = navId
  const t = useI18n()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const statusBarHeight = useStatusbarHeight()
  const navTitle = useNavTitle(id)
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || navTitle
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSourceTestPage =
    id === 'nav_setting' && titleOverride === t('setting_basic_source_test_title')
  const isSearchPage = id === 'nav_search'
  const showSearchEntry = id === 'nav_setting'
  const canOpenMenu = true
  /*
    非实体界面（工具栏那几页：小爱协同 / 下载 / 插件 / 主题 / 设置）：
    左上角应该是**返回**，不是汉堡 —— 它们是叠在实体页之上的次级页（用户 2026-11-03 要求）。
    返回目标 = 最近停留的那个实体页（`v3BackNav`）。
  */
  // 只认工具页白名单：认不出来 → 汉堡（绝不吃掉实体页的抽屉入口）
  const isToolPage = TOOL_NAV_IDS.includes(id)
  const showBackButton = isSettingDetail || isToolPage
  const openMenu = () => {
    if (isSettingDetail) requestSettingDetailBack()
    else if (onBack) onBack()
    else if (isToolPage) backToEntityNav()
    else global.app_event.changeMenuVisible(true)
  }
  const pageActions = useHeaderActions(id)
  const pageCenter = useHeaderCenter(id)
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={[styles.left, pageCenter ? styles.leftHug : null]}>
        {canOpenMenu ? (
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: surface.surface, borderColor: surface.border }]}
            onPress={openMenu}
            accessibilityRole="button"
            accessibilityLabel={showBackButton ? '返回' : '打开菜单'}
          >
            <Icon
              color={theme['c-app-bar-font']}
              name={showBackButton ? 'chevron-left' : 'menu'}
              size={18}
            />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.titleBtn, pageCenter ? styles.titleBtnHug : null]}
          onPress={canOpenMenu ? openMenu : undefined}
        >
          <Text style={styles.leftTitle} size={22} color={theme['c-app-bar-font']}>
            {title}
          </Text>
        </TouchableOpacity>
      </View>
      {pageCenter ? <View style={styles.centerSlot}>{pageCenter}</View> : null}
      {isSearchPage ? (
        headerComponents[id]
      ) : !showSearchEntry || isSourceTestPage || pageActions ? null : (
        <GlobalSearch />
      )}
      {pageActions ? <View style={styles.actions}>{pageActions}</View> : null}
    </View>
  )
}

const RightHeader = ({ navId }: { navId: CommonState['navActiveId'] }) => {
  const theme = useTheme()
  const surface = useSurface()
  const id = navId
  const t = useI18n()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const statusBarHeight = useStatusbarHeight()
  const navTitle = useNavTitle(id)
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || navTitle
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSourceTestPage =
    id === 'nav_setting' && titleOverride === t('setting_basic_source_test_title')
  const isSearchPage = id === 'nav_search'
  const showSearchEntry = id === 'nav_setting'
  const canOpenMenu = true
  /*
    非实体界面（工具栏那几页：小爱协同 / 下载 / 插件 / 主题 / 设置）：
    左上角应该是**返回**，不是汉堡 —— 它们是叠在实体页之上的次级页（用户 2026-11-03 要求）。
    返回目标 = 最近停留的那个实体页（`v3BackNav`）。
  */
  // 只认工具页白名单：认不出来 → 汉堡（绝不吃掉实体页的抽屉入口）
  const isToolPage = TOOL_NAV_IDS.includes(id)
  const showBackButton = isSettingDetail || isToolPage
  const openMenu = () => {
    if (isSettingDetail) requestSettingDetailBack()
    else if (isToolPage) backToEntityNav()
    else global.app_event.changeMenuVisible(true)
  }
  const pageActions = useHeaderActions(id)
  const pageCenter = useHeaderCenter(id)
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={[styles.left, pageCenter ? styles.leftHug : null]}>
        <TouchableOpacity
          style={[styles.titleBtn, pageCenter ? styles.titleBtnHug : null]}
          onPress={canOpenMenu ? openMenu : undefined}
          accessibilityRole="button"
          accessibilityLabel={isSettingDetail ? '返回' : title}
        >
          {isSettingDetail ? <Icon color={theme['c-font']} name="chevron-left" size={18} /> : null}
          <Text style={styles.rightTitle} size={22} color={theme['c-app-bar-font']}>
            {title}
          </Text>
        </TouchableOpacity>
      </View>
      {pageCenter ? <View style={styles.centerSlot}>{pageCenter}</View> : null}
      {isSearchPage ? (
        headerComponents[id]
      ) : !showSearchEntry || isSourceTestPage || pageActions ? null : (
        <GlobalSearch />
      )}
      {pageActions ? <View style={styles.actions}>{pageActions}</View> : null}
      {canOpenMenu ? (
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: surface.surface, borderColor: surface.border }]}
          onPress={openMenu}
          accessibilityRole="button"
          accessibilityLabel={showBackButton ? '返回' : '打开菜单'}
        >
          <Icon
            color={theme['c-app-bar-font']}
            name={showBackButton ? 'chevron-left' : 'menu'}
            size={18}
          />
        </TouchableOpacity>
      ) : null}
    </View>
  )
}

export const isOwnHeaderPage = (navActiveId: string) => {
  return (
    navActiveId === 'nav_my_playlist' ||
    navActiveId === 'nav_tx_playlist' ||
    navActiveId === 'nav_kg_playlist' ||
    navActiveId === 'nav_search' ||
    navActiveId === 'nav_love' ||
    navActiveId === 'nav_top' ||
    navActiveId === 'nav_plaza_songlist' ||
    navActiveId === 'nav_plugin_manage' ||
    navActiveId === 'nav_theme' ||
    // 下载：独立 pager 页，页内自带「下载」标题栏（2026-11-03）
    navActiveId === 'nav_download'
  )
}
export default ({
  navId: navIdProp,
  onBack,
}: {
  navId?: CommonState['navActiveId']
  /** 显式返回（工具页覆盖层用，见 `LeftHeader` 注释） */
  onBack?: () => void
}) => {
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const hideForFullscreenDetail = useHideHomeHeader()
  const activeNavId = useNavActiveId()
  const navId = navIdProp ?? activeNavId
  if (isOwnHeaderPage(navId)) return null
  return (
    <>
      <StatusBar />
      {hideForFullscreenDetail ? null : drawerLayoutPosition === 'left' ? (
        <LeftHeader navId={navId} onBack={onBack} />
      ) : (
        <RightHeader navId={navId} />
      )}
    </>
  )
}

const styles = createStyle({
  container: {
    paddingRight: 5,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  left: { flex: 1, flexDirection: 'row', paddingLeft: 12, alignItems: 'center', height: '100%' },
  btn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  actions: { flexDirection: 'row', alignItems: 'center', marginLeft: 2 },
  centerSlot: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  leftHug: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  titleBtnHug: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  titleBtn: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center' },
  leftTitle: { paddingLeft: 7, paddingRight: 16, fontWeight: '500' },
  rightTitle: { paddingLeft: 16, paddingRight: 16, fontWeight: '500' },
})
