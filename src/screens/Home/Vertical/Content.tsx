import { useCallback, useEffect, useRef, useState } from 'react'
import { InteractionManager, View } from 'react-native'
// import { getWindowSise, onDimensionChange } from '@/utils/tools'
import DrawerNav from './DrawerNav'
import Main from './Main'
import PlayerBar from '@/components/player/PlayerBar'
import { isDockLayout } from './uiLayout'
import MyPage from './MyPage'
import LeaderboardPage from './LeaderboardPage'
import SearchPage from './SearchPage'
import LibraryPage from './LibraryPage'
import HomePage from './HomePage'
import { navigations } from '@/navigation'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useSettingDetailTitle, useHideHomeHeader, useNavActiveId } from '@/store/common/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import { setNavActiveId } from '@/core/common'
import { requestOpenMyList } from '@/core/openMyListRequest'
import commonState from '@/store/common/state'

const MAX_WIDTH = scaleSizeW(420)

const Content = ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const settingDetailTitle = useSettingDetailTitle()
  const isFullscreenDetail = useHideHomeHeader()
  const hideBottomPlayer = useHideBottomPlayer()
  const useDockShell = isDockLayout()
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const theme = useTheme()
  const [v4Tab] = useState<'home' | 'mine' | 'top' | 'search' | 'library'>('home')
  const [boardsRequestedTab, setBoardsRequestedTab] = useState<'boards' | 'playlists' | null>(null)
  const handleBoardsTabHandled = useCallback(() => setBoardsRequestedTab(null), [])
  const navActiveId = useNavActiveId()
  const showV4HomePage = v4Tab === 'home' && navActiveId === 'nav_love'

  useEffect(() => {
    const handleSoloBack = () => {
      setNavActiveId(commonState.lastNavActiveId)
    }
    global.app_event.on('settingSoloBack', handleSoloBack)
    return () => {
      global.app_event.off('settingSoloBack', handleSoloBack)
    }
  }, [])

  useEffect(() => {
    const changeVisible = (visible: boolean) => {
      if (visible) {
        drawer.current?.openDrawer()
      } else {
        drawer.current?.closeDrawer()
      }
    }

    global.app_event.on('changeMenuVisible', changeVisible)

    return () => {
      global.app_event.off('changeMenuVisible', changeVisible)
    }
  }, [])

  const [navMounted, setNavMounted] = useState(false)
  useEffect(() => {
    const interaction = InteractionManager.runAfterInteractions(() => {
      setNavMounted(true)
    })
    const timer = setTimeout(() => {
      setNavMounted(true)
    }, 500)
    return () => {
      interaction.cancel()
      clearTimeout(timer)
    }
  }, [])
  const navigationView = useCallback(() => (navMounted ? <DrawerNav /> : null), [navMounted])
  // console.log('render drawer content')

  if (useDockShell) {
    return (
      <View style={styles.v4Container}>
          <View style={styles.v4Source} nativeID={LIQUID_GLASS_SOURCE_ID} collapsable={false}>
            {v4Tab === 'mine' ? (
              <MyPage
                onOpenPlaylist={(listId) => {
                  requestOpenMyList(listId)
                  setNavActiveId('nav_love')
                  global.app_event.openMyList(listId)
                }}
                onOpenNav={(navId) => {
                  setNavActiveId(navId as never)
                }}
              />
            ) : v4Tab === 'top' ? (
              <LeaderboardPage
                requestedTab={boardsRequestedTab ?? undefined}
                onRequestedTabHandled={handleBoardsTabHandled}
              />
            ) : v4Tab === 'search' ? (
              <SearchPage />
            ) : v4Tab === 'library' ? (
              <LibraryPage />
            ) : showV4HomePage ? (
              <HomePage
                onOpenArtist={(artist) =>
                  navigations.pushArtistDetailScreen(componentId, {
                    id: artist.id,
                    mid: artist.mid,
                    name: artist.name,
                    picUrl: artist.cover,
                    source: artist.source,
                  })
                }
                onOpenAlbum={(album) =>
                  navigations.pushAlbumDetailScreen(componentId, {
                    id: album.id,
                    name: album.name,
                    author: album.artist,
                    source: album.source,
                  })
                }
              />
            ) : null }
            {v4Tab === 'mine' ||
            v4Tab === 'top' ||
            v4Tab === 'search' ||
            v4Tab === 'library' ||
            showV4HomePage ? null : (
              <Main />
            )}
          </View>
          {isFullscreenDetail || hideBottomPlayer ? null : (
            <View style={styles.dockRow}>
              {isFixedBottomPlayer ? (
                <PlayerBar componentId={componentId} isHome />
              ) : (
                floatingPlayerSlot
              )}
            </View>
          )}
        </View>
    )
  }

  return (
    <DrawerLayoutFixed
      ref={drawer}
      widthPercentage={0.82}
      widthPercentageMax={MAX_WIDTH}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      drawerPosition={drawerLayoutPosition}
      drawerLockMode={settingDetailTitle || isFullscreenDetail ? 'locked-closed' : undefined}
      renderNavigationView={navigationView}
      sourceNativeId={LIQUID_GLASS_SOURCE_ID}
      overlayContent={floatingPlayerSlot}
    >
      <Main />
      {/* <View style={styles.container}>
      </View> */}
    </DrawerLayoutFixed>
  )
}

// const styles = createStyle({
//   container: {
//     flex: 1,
//   },
// })

const styles = {
  dockRow: {
    width: '100%' as const,
    justifyContent: 'center' as const,
    zIndex: 50,
  },
  v4Container: {
    flex: 1,
    position: 'relative' as const,
  },
  v4Source: {
    flex: 1,
  },
}

export default Content
