import { memo } from 'react'
import { View } from 'react-native'

import Aside from './Aside'
import StatusBar from '@/components/common/StatusBar'
import Header from './Header'
import Main from './Main'
import PlayerBar from '@/components/player/PlayerBar'
import ToolOverlay from '../Vertical/ToolOverlay'
import { useSettingValue } from '@/store/setting/hook'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { createStyle } from '@/utils/tools'

/**
 * Landscape home.
 *
 * 2026-11-05 user requirement:
 * 1. Drop "tap the logo to open the portrait drawer". Landscape used to stack a `DrawerNav`
 *    panel (a second sidebar) on top of the permanent `Aside`: it duplicated the aside, and its
 *    transform/overlay hit-testing made taps inside the panel do nothing.
 * 2. Restore landscape's original shape: permanent `Aside` column on the left, content column on
 *    the right (Header / Main / player bar), with no second sidebar.
 *
 * That is why this file no longer owns `open / mounted / progress / overlay / panel`, no longer
 * listens to `changeMenuVisible`, and no longer writes `drawerOpenState`: landscape has no
 * drawer to open.
 */
export default memo(({ componentId }: { componentId: string }) => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const hideBottomPlayer = useHideBottomPlayer()

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <Aside />
        <View style={styles.content}>
          <View style={styles.page}>
            <Header />
            <Main />
            {/*
              2026-11-05: the tool layer (plugin manage / theme manage / downloads / XiaoAi /
              settings) used to be mounted only in `Vertical/Content`, so the same entries in the
              landscape Aside called `openToolPage()` with nothing listening, i.e. "tapping does
              nothing". Landscape needs its own copy for those pages to open.

              2026-11-07: that copy sat next to the row container, so opening a tool page covered
              the Aside too and the user had to back out before picking the next entry. It now
              lives inside the page area (`pane`), clipped by `styles.content`: the aside and the
              bottom player bar stay visible and every entry stays one tap away.
            */}
            <ToolOverlay variant="pane" />
          </View>
          {!hideBottomPlayer && isFixedBottomPlayer ? (
            <PlayerBar componentId={componentId} isHome insideContentColumn />
          ) : null}
        </View>
      </View>
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
  /** header + page area; the tool pane is clipped to exactly this box */
  page: {
    flex: 1,
    overflow: 'hidden',
  },
})
