// @flow

import { Navigation } from 'react-native-navigation'

import { Provider } from '@/store/Provider'
import Visualizer from '@/screens/PlayDetail/Visualizer'

import {
  HOME_SCREEN,
  PLAY_DETAIL_SCREEN,
  VISUALIZER_SCREEN,
  SONGLIST_DETAIL_SCREEN,
  COMMENT_SCREEN,
  VERSION_MODAL,
  PACT_MODAL,
  ARTIST_DETAIL_SCREEN,
  SYNC_MODE_MODAL,
  ALBUM_DETAIL_SCREEN,
  LOCAL_FAVORITES_DETAIL_SCREEN,
  DOWNLOAD_MANAGER_SCREEN,
  SIMILAR_SONGS_SCREEN,
  ANNOUNCEMENT_MODAL,
  XIAOAI_HELP_MODAL,
  XIAOAI_DEVICE_MODAL,
  DEBUG_PANEL_SCREEN,
  ANDROID_VERSION_WARNING_MODAL,
  THEME_EDITOR_SCREEN,
  COLOR_PICKER_MODAL,
  ARTIST_SELECTOR_MODAL,
  PLAY_STATS_SCREEN,
  TOOL_PAGE_SCREEN,
  // SETTING_SCREEN,
} from './screenNames'
import VersionModal from './components/VersionModal'
import PactModal from './components/PactModal'
import SyncModeModal from './components/SyncModeModal'
import AnnouncementModal from './components/AnnouncementModal'
import XiaoaiHelpModal from './components/XiaoaiHelpModal'
import XiaoaiDeviceModal from './components/XiaoaiDeviceModal'
import DownloadManager from '@/screens/DownloadManager'
import ToolPage from '@/screens/ToolPage'
import DebugPanel from '@/screens/DebugPanel'
import AndroidVersionWarningModal from './components/AndroidVersionWarningModal'
import { OverlayHostProvider } from '@/components/common/OverlayHost'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import ThemeEditor from '@/screens/ThemeEditor'
import ColorPickerModal from './components/ColorPickerModal'
import ArtistSelectorOverlay from './components/ArtistSelectorOverlay'
import PlayStatsScreen from '@/screens/PlayStatsScreen'
function WrappedComponent(Component: any) {
  return function inject(props: Record<string, any>) {
    const EnhancedComponent = () => (
      <Provider>
        <ErrorBoundary>
          <OverlayHostProvider>
            <Component {...props} />
          </OverlayHostProvider>
        </ErrorBoundary>
      </Provider>
    )

    return <EnhancedComponent />
  }
}

export default () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const screens = require('@/screens')
  const Home = screens.Home
  const PlayDetail = screens.PlayDetail
  const SonglistDetail = screens.SonglistDetail
  const Comment = screens.Comment
  const ArtistDetail = screens.ArtistDetail
  const AlbumDetail = screens.AlbumDetail
  const LocalFavoritesDetail = screens.LocalFavoritesDetail
  const SimilarSongs = screens.SimilarSongs
  Navigation.registerComponent(HOME_SCREEN, () => WrappedComponent(Home))
  Navigation.registerComponent(PLAY_DETAIL_SCREEN, () => WrappedComponent(PlayDetail))
  Navigation.registerComponent(VISUALIZER_SCREEN, () => WrappedComponent(Visualizer))
  Navigation.registerComponent(SONGLIST_DETAIL_SCREEN, () => WrappedComponent(SonglistDetail))
  Navigation.registerComponent(COMMENT_SCREEN, () => WrappedComponent(Comment))
  Navigation.registerComponent(VERSION_MODAL, () => WrappedComponent(VersionModal))
  Navigation.registerComponent(PACT_MODAL, () => WrappedComponent(PactModal))
  Navigation.registerComponent(ARTIST_DETAIL_SCREEN, () => WrappedComponent(ArtistDetail))
  Navigation.registerComponent(ALBUM_DETAIL_SCREEN, () => WrappedComponent(AlbumDetail))
  Navigation.registerComponent(LOCAL_FAVORITES_DETAIL_SCREEN, () =>
    WrappedComponent(LocalFavoritesDetail)
  )
  Navigation.registerComponent(SYNC_MODE_MODAL, () => WrappedComponent(SyncModeModal))
  Navigation.registerComponent(DOWNLOAD_MANAGER_SCREEN, () => WrappedComponent(DownloadManager))
  Navigation.registerComponent(SIMILAR_SONGS_SCREEN, () => WrappedComponent(SimilarSongs))
  Navigation.registerComponent(ANNOUNCEMENT_MODAL, () => WrappedComponent(AnnouncementModal))
  Navigation.registerComponent(XIAOAI_HELP_MODAL, () => WrappedComponent(XiaoaiHelpModal))
  Navigation.registerComponent(XIAOAI_DEVICE_MODAL, () => WrappedComponent(XiaoaiDeviceModal))
  Navigation.registerComponent(DEBUG_PANEL_SCREEN, () => WrappedComponent(DebugPanel))
  Navigation.registerComponent(ANDROID_VERSION_WARNING_MODAL, () =>
    WrappedComponent(AndroidVersionWarningModal)
  )
  Navigation.registerComponent(THEME_EDITOR_SCREEN, () => WrappedComponent(ThemeEditor))
  Navigation.registerComponent(COLOR_PICKER_MODAL, () => WrappedComponent(ColorPickerModal))
  Navigation.registerComponent(ARTIST_SELECTOR_MODAL, () => WrappedComponent(ArtistSelectorOverlay))
  Navigation.registerComponent(PLAY_STATS_SCREEN, () => WrappedComponent(PlayStatsScreen))
  Navigation.registerComponent(TOOL_PAGE_SCREEN, () => WrappedComponent(ToolPage))

  console.info('All screens have been registered...')
}
