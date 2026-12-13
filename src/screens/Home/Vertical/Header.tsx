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
import { scaleSizeH, setSpText } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'
import { type InitState as CommonState } from '@/store/common/state'
import SearchTypeSelector from '@/screens/Home/Views/Search/SearchTypeSelector'
import GlobalSearch from '@/components/GlobalSearch'
import React from 'react'
import { requestSettingDetailBack } from '@/core/common'
import { backToEntityNav, TOOL_NAV_IDS } from './v3BackNav'
import { useHeaderActions, useHeaderCenter } from './headerActions'
import { useAk } from '../Views/Setting/prts/useAk'
import { useSettingSectionCount } from '../Views/Setting/components/Section'

const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}

const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

const SETTING_GROUP_COUNT = 6

export const SettingGroupCount = ({ count: countProp }: { count?: number } = {}) => {
  const theme = useTheme()
  const { ak } = useAk()
  const liveCount = useSettingSectionCount()
  const count = countProp ?? liveCount
  return (
    <View style={styles.settingCount}>
      <Text
        size={12}
        color={ak.accent}
        style={{
          fontFamily: 'monospace',
          fontWeight: '700',
          fontSize: setSpText(12),
          letterSpacing: 0.6,
        }}
      >
        {String(count).padStart(2, '0')}
      </Text>
      <Text
        size={10}
        color={theme['c-app-bar-font']}
        style={{
          fontFamily: 'monospace',
          fontWeight: '700',
          fontSize: setSpText(10),
          letterSpacing: 1.4,
          opacity: 0.55,
        }}
      >
        GROUPS
      </Text>
    </View>
  )
}

const useNavTitle = (id: CommonState['navActiveId']) => {
  const t = useI18n()
  if (id === 'nav_webdav' || id === 'nav_onedrive') return t('nav_drive')
  if (id === 'nav_love') return '首页'
  if (id === 'nav_top') return '榜单'
  if (id === 'nav_plaza_songlist') return '歌单'
  return t(id)
}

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
  const canOpenMenu = true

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
  const { ak } = useAk()
  const isSetting = id === 'nav_setting'
  const isSettingHome = isSetting && !isSettingDetail && !isSourceTestPage && !titleOverride && !global.lx.settingDetailActive

  if (isSettingHome) {
    return (
      <View style={{ paddingTop: statusBarHeight, zIndex: 10 }}>
        <View style={styles.settingHead}>
          <TouchableOpacity
            style={[
              styles.btn,
              { backgroundColor: surface.surface, borderColor: surface.border },
            ]}
            onPress={openMenu}
            accessibilityRole="button"
            accessibilityLabel="打开菜单"
          >
            <Icon color={theme['c-app-bar-font']} name="chevron-left" size={18} />
          </TouchableOpacity>
          <View
              style={styles.settingTitle}
            >
            <Text
              size={21}
              color={theme['c-app-bar-font']}
              numberOfLines={1}
              style={{ fontSize: setSpText(21), fontWeight: '800', letterSpacing: 0.2 }}
            >
              {title}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <SettingGroupCount count={SETTING_GROUP_COUNT} />
        </View>
        <View style={styles.settingSearchRow}>
          <GlobalSearch full />
        </View>
      </View>
    )
  }

  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View
        style={[
          styles.left,
          pageCenter ? styles.leftHug : null,
          isSetting ? styles.headerRowSetting : null,
        ]}
      >
        {canOpenMenu ? (
          <TouchableOpacity
            style={[
              styles.btn,
              { backgroundColor: surface.surface, borderColor: surface.border },
            ]}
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
          {isSetting ? (
            <View style={[styles.settingTitle, { borderLeftColor: ak.accent }]}>
              <Text
                size={21}
                color={theme['c-app-bar-font']}
                numberOfLines={1}
                style={{ fontSize: setSpText(21), fontWeight: '800', letterSpacing: 0.2 }}
              >
                {title}
              </Text>
            </View>
          ) : (
            <Text style={styles.leftTitle} size={22} color={theme['c-app-bar-font']}>
              {title}
            </Text>
          )}
        </TouchableOpacity>
      </View>
      {pageCenter ? <View style={styles.centerSlot}>{pageCenter}</View> : null}
      {isSearchPage ? (
        headerComponents[id]
      ) : isSetting ? (
        <View style={styles.detailCount}>
          <SettingGroupCount />
        </View>
      ) : null}
      {pageActions ? <View style={styles.actions}>{pageActions}</View> : null}
    </View>
  )
}

const RightHeader = ({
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
  const isSearchPage = id === 'nav_search'
  const canOpenMenu = true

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
        <TouchableOpacity
          style={[styles.titleBtn, pageCenter ? styles.titleBtnHug : null]}
          onPress={canOpenMenu ? openMenu : undefined}
          accessibilityRole="button"
          accessibilityLabel={isSettingDetail ? '返回' : title}
        >
          <Text style={styles.rightTitle} size={22} color={theme['c-app-bar-font']}>
            {title}
          </Text>
        </TouchableOpacity>
      </View>
      {pageCenter ? <View style={styles.centerSlot}>{pageCenter}</View> : null}
      {isSearchPage ? (
        headerComponents[id]
      ) : id === 'nav_setting' ? (
        isSettingDetail ? (
          <View style={styles.detailCount}>
            <SettingGroupCount />
          </View>
        ) : (
          <GlobalSearch />
        )
      ) : null}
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
    navActiveId === 'nav_download' ||
    navActiveId === 'nav_local_music'
  )
}
export default ({
  navId: navIdProp,
  onBack,
}: {
  navId?: CommonState['navActiveId']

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
        <RightHeader navId={navId} onBack={onBack} />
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
  headerRowSetting: { paddingLeft: 16, gap: 7 },
  settingHead: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 7,
    height: scaleSizeH(HEADER_HEIGHT),
  },
  settingSearchRow: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10 },
  settingTitle: { flexShrink: 0, marginLeft: 0 },
  settingCount: {
    flexShrink: 0,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  detailCount: { marginRight: 11 },
  rightTitle: { paddingLeft: 16, paddingRight: 16, fontWeight: '500' },
})
