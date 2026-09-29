import { useRef } from 'react'
import { View } from 'react-native'

import { createStyle } from '@/utils/tools'
import { usePlayMusicInfo } from '@/store/player/hook'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import DesktopLyricBtn from '../components/DesktopLyricBtn'
import CommentBtn from '../components/CommentBtn'
import HeaderBtn from '../components/Btn'
import TimeoutExitBtn from './TimeoutExitBtn'
import MusicAddBtn from './MusicAddBtn'
import usePageScale from '../usePageScale'

export default () => {
  const popupRef = useRef<SettingPopupType>(null)
  const playMusicInfo = usePlayMusicInfo()
  const isOneDrive = isOneDriveMusicInfo(playMusicInfo.musicInfo)
  const { s } = usePageScale()

  return (
    <View style={{ ...styles.container, gap: s(4) }}>
      <DesktopLyricBtn />
      {isOneDrive ? null : <CommentBtn />}
      <TimeoutExitBtn />
      <MusicAddBtn />
      <HeaderBtn icon="slider" onPress={() => popupRef.current?.show()} />
      <SettingPopup ref={popupRef} direction="horizontal" />
    </View>
  )
}

const styles = createStyle({
  container: {
    flexShrink: 0,
    flexGrow: 0,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    height: '100%',
    left: 0,
    zIndex: 1,
  },
})
