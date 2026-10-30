import { View, TouchableOpacity } from 'react-native'
import { useTheme } from '@/store/theme/hook'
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
import { isDockLayout } from './uiLayout'

const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}

/**
 * 「顶栏上的菜单/返回按钮现在按下去有用吗」。
 *
 * 样式四的双 Dock 外壳不挂抽屉（`Vertical/Content.tsx:133` 明写本分支侧边栏完全不存在、
 * `DrawerLayoutFixed` 只在非 Dock 分支渲染），所以 `changeMenuVisible` 事件在那里**没有接收者**，
 * `drawer.current?.openDrawer()` 在 ref 为空时静默不动作 —— 留着按钮就是「点了没反应」。
 *
 * 但设置详情的「返回」走 `requestSettingDetailBack()`，与抽屉无关，必须一直可用。
 * 所以判据是「有抽屉 或 是设置详情」，不是单纯看档位。
 */
const useMenuActionable = (isSettingDetail: boolean) => {
  const hasDrawer = !isDockLayout(useSettingValue('list.uiLayout'))
  return isSettingDetail || hasDrawer
}
const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

/**
 * 顶栏标题取 i18n，唯一例外：v3 的 `nav_love` 是默认主页面，
 * 抽屉入口叫「首页」（用户 2026-10-30 要求），标题跟着一致，否则入口写「首页」、页面顶栏写「我的列表」。
 */
const useNavTitle = (id: CommonState['navActiveId']) => {
  const t = useI18n()
  const uiLayout = useSettingValue('list.uiLayout')
  if (uiLayout === 'v3') {
    // 与抽屉入口同名：首页（样式四 HomePage）/ 榜单（样式四 LeaderboardPage）
    if (id === 'nav_love') return '首页'
    if (id === 'nav_top') return '榜单'
  }
  return t(id)
}

const LeftHeader = () => {
  const theme = useTheme()
  const id = useNavActiveId()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const statusBarHeight = useStatusbarHeight()
  const navTitle = useNavTitle(id)
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || navTitle
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSearchPage = id === 'nav_search'
  const canOpenMenu = useMenuActionable(isSettingDetail)
  const openMenu = () => {
    if (isSettingDetail) requestSettingDetailBack()
    else global.app_event.changeMenuVisible(true)
  }
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={styles.left}>
        {canOpenMenu ? (
          <TouchableOpacity
            style={styles.btn}
            onPress={openMenu}
            accessibilityRole="button"
            accessibilityLabel={isSettingDetail ? '返回' : '打开菜单'}
          >
            <Icon
              color={theme['c-font']}
              name={isSettingDetail ? 'chevron-left' : 'menu'}
              size={18}
            />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.titleBtn} onPress={canOpenMenu ? openMenu : undefined}>
          <Text style={styles.leftTitle} size={18}>
            {title}
          </Text>
        </TouchableOpacity>
      </View>
      {isSearchPage ? headerComponents[id] : <GlobalSearch />}
    </View>
  )
}

const RightHeader = () => {
  const theme = useTheme()
  const id = useNavActiveId()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const statusBarHeight = useStatusbarHeight()
  const navTitle = useNavTitle(id)
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || navTitle
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSearchPage = id === 'nav_search'
  const canOpenMenu = useMenuActionable(isSettingDetail)
  const openMenu = () => {
    if (isSettingDetail) requestSettingDetailBack()
    else global.app_event.changeMenuVisible(true)
  }
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={styles.left}>
        <TouchableOpacity
          style={styles.titleBtn}
          onPress={canOpenMenu ? openMenu : undefined}
          accessibilityRole="button"
          accessibilityLabel={isSettingDetail ? '返回' : title}
        >
          {isSettingDetail ? <Icon color={theme['c-font']} name="chevron-left" size={18} /> : null}
          <Text style={styles.rightTitle} size={18}>
            {title}
          </Text>
        </TouchableOpacity>
      </View>
      {isSearchPage ? headerComponents[id] : <GlobalSearch />}
      {canOpenMenu ? (
        <TouchableOpacity
          style={styles.btn}
          onPress={openMenu}
          accessibilityRole="button"
          accessibilityLabel={isSettingDetail ? '返回' : '打开菜单'}
        >
          <Icon color={theme['c-font']} name={isSettingDetail ? 'chevron-left' : 'menu'} size={18} />
        </TouchableOpacity>
      ) : null}
    </View>
  )
}

/**
 * 样式三里「整页换成样式四页面」的两个 nav 页：音乐库 → `MyPage`、搜索 → `SearchPage`
 * （见 `Views/OnlinePlaylist/index.tsx` 与 `Vertical/Main.tsx` 的 pages 表）。
 *
 * 这两页都自带状态栏留白 + 大字标题行，共用顶栏必须整条让位：否则会出现
 * 双标题、两组右上角图标，顶部还多出一整条标题栏高度。
 * `<StatusBar />` 是命令式的 RN StatusBar（不占布局），页面那边自己也会设一次，重复无害。
 * 抽屉入口由页面标题行左侧的 `DrawerMenuButton` 承担（`Vertical/DrawerMenuButton.tsx`）。
 */
const isV3OwnHeaderPage = (uiLayout: string, navActiveId: string) =>
  uiLayout === 'v3' &&
  (navActiveId === 'nav_my_playlist' ||
    navActiveId === 'nav_tx_playlist' ||
    navActiveId === 'nav_kg_playlist' ||
    navActiveId === 'nav_search' ||
    // 首页（样式四 HomePage）与榜单（样式四 LeaderboardPage）也自带标题栏
    navActiveId === 'nav_love' ||
    navActiveId === 'nav_top')

export default () => {
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  // 有整屏覆盖的子页面（歌单详情等）打开时隐藏顶栏：竖屏下详情页是铺满全屏的（不只是横屏收顶栏），
  // 覆盖层只铺满导航页区域，顶栏留在上面会让页面显得不独立。
  const hideForFullscreenDetail = useHideHomeHeader()
  const uiLayout = useSettingValue('list.uiLayout')
  const navActiveId = useNavActiveId()
  if (isV3OwnHeaderPage(uiLayout, navActiveId)) return null
  return (
    <>
      <StatusBar />
      {hideForFullscreenDetail ? null : drawerLayoutPosition === 'left' ? (
        <LeftHeader />
      ) : (
        <RightHeader />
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
  left: { flex: 1, flexDirection: 'row', paddingLeft: 5, alignItems: 'center', height: '100%' },
  btn: { width: HEADER_HEIGHT, alignItems: 'center', justifyContent: 'center', height: '100%' },
  titleBtn: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center' },
  leftTitle: { paddingLeft: 14, paddingRight: 16 },
  rightTitle: { paddingLeft: 16, paddingRight: 16 },
})
