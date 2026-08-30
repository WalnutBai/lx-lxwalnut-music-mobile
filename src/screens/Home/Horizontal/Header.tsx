import { View } from 'react-native'
import { useNavActiveId, useStatusbarHeight, usePlaylistTitle } from '@/store/common/hook'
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
const headerComponents: Partial<Record<CommonState['navActiveId'], React.ReactNode>> = {
  nav_search: <SearchTypeSelector />,
}

const HEADER_HEIGHT = _HEADER_HEIGHT * 0.8

const LeftHeader = () => {
  const id = useNavActiveId()
  const playlistTitle = usePlaylistTitle()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const title = playlistTitle || t(id)
  const isSearchPage = id === 'nav_search'
  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={styles.left}>
        <Text style={styles.leftTitle} size={18}>
          {title}
        </Text>
      </View>
      {isSearchPage ? headerComponents[id] : <GlobalSearch />}
    </View>
  )
}
const RightHeader = () => {
  const t = useI18n()
  const id = useNavActiveId()
  const playlistTitle = usePlaylistTitle()
  const statusBarHeight = useStatusbarHeight()
  const title = playlistTitle || t(id)
  const isSearchPage = id === 'nav_search'

  return (
    <View
      style={{
        ...styles.container,
        height: scaleSizeH(HEADER_HEIGHT) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}
    >
      <View style={styles.left}>
        <Text style={styles.rightTitle} size={18}>
          {title}
        </Text>
      </View>
      {isSearchPage ? headerComponents[id] : <GlobalSearch />}
    </View>
  )
}

const Header = () => {
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')

  return (
    <>
      <StatusBar />
      {drawerLayoutPosition == 'left' ? <LeftHeader /> : <RightHeader />}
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
  left: {
    flex: 1,
    flexDirection: 'row',
    paddingLeft: 5,
    alignItems: 'center',
    height: '100%',
  },
  btn: {
    width: HEADER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
  },
  titleBtn: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
  },
  leftTitle: {
    paddingLeft: 10,
    paddingRight: 16,
  },
  rightTitle: {
    paddingLeft: 16,
    paddingRight: 16,
  },
})

export default Header
