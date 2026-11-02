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

const useNavTitle = (id: CommonState['navActiveId']) => {
  const t = useI18n()
  if (id === 'nav_webdav' || id === 'nav_onedrive') return t('nav_drive')
  return t(id)
}

const Header = () => {
  const theme = useTheme()
  const id = useNavActiveId()
  const titleOverride = useSettingDetailTitle()
  const playlistTitle = usePlaylistTitle()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const navTitle = useNavTitle(id)
  const title =
    titleOverride || (ONLINE_PLAYLIST_NAV_IDS.includes(id) ? playlistTitle : null) || navTitle
  const isSettingDetail =
    id === 'nav_setting' && (Boolean(titleOverride) || global.lx.settingDetailActive)
  const isSourceTestPage =
    id === 'nav_setting' && titleOverride === t('setting_basic_source_test_title')
  const isSearchPage = id === 'nav_search'
  const hideForFullscreenDetail = useHideHomeHeader()
  const isOwnHeaderPage =
    id === 'nav_my_playlist' ||
    id === 'nav_tx_playlist' ||
    id === 'nav_kg_playlist' ||
    id === 'nav_search' ||
    id === 'nav_love' ||
    id === 'nav_top' ||
    id === 'nav_plaza_songlist' ||
    id === 'nav_plugin_manage' ||
    id === 'nav_theme' ||
    id === 'nav_download'
  const handleTitlePress = () => {
    if (isSettingDetail) requestSettingDetailBack()
  }

  if (hideForFullscreenDetail || isOwnHeaderPage) return null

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
      {isSearchPage ? (
        headerComponents[id]
      ) : id !== 'nav_setting' || isSourceTestPage ? null : (
        <GlobalSearch />
      )}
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
