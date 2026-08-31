import { View, TouchableOpacity, PanResponder } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import {
  useNavActiveId,
  useStatusbarHeight,
  usePlaylistTitle,
  useSettingDetailTitle,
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
import React, { useRef } from 'react'
import { requestSettingDetailBack } from '@/core/common'

const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}
const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

const LeftHeader = () => {
  const theme = useTheme()
  const id = useNavActiveId()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || t(id)
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSearchPage = id === 'nav_search'
  const openMenu = () => {
    if (isSettingDetail) requestSettingDetailBack()
    else global.app_event.changeMenuVisible(true)
  }
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) && Math.abs(gestureState.dx) > 10,
      onPanResponderRelease: (_, gestureState) => {
        if (!isSettingDetail && gestureState.dx > 40) global.app_event.changeMenuVisible(true)
      },
    })
  ).current
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
      {...panResponder.panHandlers}
    >
      <View style={styles.left}>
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
        <TouchableOpacity style={styles.titleBtn} onPress={openMenu}>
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
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || t(id)
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSearchPage = id === 'nav_search'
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
          onPress={openMenu}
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
      <TouchableOpacity
        style={styles.btn}
        onPress={openMenu}
        accessibilityRole="button"
        accessibilityLabel={isSettingDetail ? '返回' : '打开菜单'}
      >
        <Icon color={theme['c-font']} name={isSettingDetail ? 'chevron-left' : 'menu'} size={18} />
      </TouchableOpacity>
    </View>
  )
}

export default () => {
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  return (
    <>
      <StatusBar />
      {drawerLayoutPosition === 'left' ? <LeftHeader /> : <RightHeader />}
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
