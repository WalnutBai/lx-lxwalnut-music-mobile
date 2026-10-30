import { View, TouchableOpacity } from 'react-native'
import {
  useNavActiveId,
  useStatusbarHeight,
  usePlaylistTitle,
  useSettingDetailTitle,
  useHideHomeHeader,
} from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'
import { useSettingValue } from '@/store/setting/hook'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'
import { type InitState as CommonState } from '@/store/common/state'
import SearchTypeSelector from '@/screens/Home/Views/Search/SearchTypeSelector'
import GlobalSearch from '@/components/GlobalSearch'
import { Icon } from '@/components/common/Icon'
import { requestSettingDetailBack } from '@/core/common'

const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}
const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

const HEADER_HEIGHT = _HEADER_HEIGHT * 0.8

const Header = () => {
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
  // 有整屏覆盖的子页面（歌单详情等）打开时隐藏顶栏，让覆盖层完全独立
  const hideForFullscreenDetail = useHideHomeHeader()
  // 样式三里「整页换成样式四页面」的两页（音乐库 → MyPage、搜索 → SearchPage）都自带标题行，
  // 横屏这条顶栏若还在就是双标题 + 双图标（理由同 `Vertical/Header.tsx`）。
  // 横屏没有抽屉（常驻 Aside），所以那边不需要补汉堡。
  const uiLayout = useSettingValue('list.uiLayout')
  const isV3OwnHeaderPage =
    uiLayout === 'v3' &&
    (id === 'nav_my_playlist' ||
      id === 'nav_tx_playlist' ||
      id === 'nav_kg_playlist' ||
      id === 'nav_search' ||
      // 首页（HomePage）与榜单（LeaderboardPage）也自带标题栏
      id === 'nav_love' ||
      id === 'nav_top')
  const handleTitlePress = () => {
    if (isSettingDetail) requestSettingDetailBack()
  }

  if (hideForFullscreenDetail || isV3OwnHeaderPage) return null

  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <TouchableOpacity
        style={styles.titleButton}
        onPress={handleTitlePress}
        accessibilityRole="button"
        accessibilityLabel={isSettingDetail ? '返回' : title}
      >
        {isSettingDetail ? <Icon name="chevron-left" size={18} color={theme['c-font']} /> : null}
        <Text style={styles.leftTitle} size={18}>
          {title}
        </Text>
      </TouchableOpacity>
      {isSearchPage ? headerComponents[id] : <GlobalSearch />}
    </View>
  )
}

export default Header

const styles = createStyle({
  container: {
    paddingRight: 5,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  titleButton: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center' },
  leftTitle: { paddingLeft: 10, paddingRight: 16 },
})
