import { useMemo, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import Equalizer from '@/screens/Home/Views/Setting/settings/Equalizer'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import SubPanel, { type SubPanelType } from './SubPanel'
import SettingPlaybackRate from '../settings/SettingPlaybackRate'
import SettingVolume from '../settings/SettingVolume'
import { adjustColorOpacity } from '../cardColor'

type ActionKey = 'speed' | 'volume' | 'equalizer' | 'timer'

const ACTIONS: ReadonlyArray<{ key: ActionKey; label: string; icon: string }> = [
  { key: 'speed', label: '变速变调', icon: 'playback-rate' },
  { key: 'volume', label: '音量', icon: 'volume-medium' },
  { key: 'equalizer', label: '均衡器', icon: 'slider' },
  { key: 'timer', label: '定时关闭', icon: 'music_time' },
]

const SECTION_OPACITY = 45

const SPEED_PANEL_HEIGHT = 220
const VOLUME_PANEL_HEIGHT = 200
const EQUALIZER_PANEL_RATIO = 0.66

const QuickActions = () => {
  const theme = useTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const scale = getPageScaleSoft(windowWidth)
  const s = (value: number) => Math.round(value * scale)

  const speedRef = useRef<SubPanelType>(null)
  const volumeRef = useRef<SubPanelType>(null)
  const equalizerRef = useRef<SubPanelType>(null)
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const timeInfo = useTimeInfo()

  const equalizerHeight = useMemo(
    () => Math.floor((windowHeight || 800) * EQUALIZER_PANEL_RATIO),
    [windowHeight]
  )

  const handlePress = (key: ActionKey) => {
    switch (key) {
      case 'speed':
        speedRef.current?.show()
        break
      case 'volume':
        volumeRef.current?.show()
        break
      case 'equalizer':
        equalizerRef.current?.show()
        break
      case 'timer':
        timerModalRef.current?.show()
        break
    }
  }

  return (
    <>
      <View
        style={[
          styles.row,
          {
            borderRadius: s(12),
            paddingVertical: s(8),
            paddingHorizontal: s(6),
            backgroundColor: adjustColorOpacity(theme['c-main-background'], SECTION_OPACITY),
          },
        ]}
      >
        {ACTIONS.map(({ key, label, icon }) => {
          const active = key === 'timer' && timeInfo.active
          const tint = active ? theme['c-primary-font-active'] : theme['c-primary-font']
          return (
            <TouchableOpacity
              key={key}
              accessibilityRole="button"
              accessibilityLabel={label}
              activeOpacity={0.7}
              onPress={() => handlePress(key)}
              style={styles.item}
            >
              <View
                style={[
                  styles.iconWrap,
                  {
                    width: s(40),
                    height: s(40),
                    borderRadius: s(12),
                    backgroundColor: theme['c-content-background'],
                  },
                ]}
              >
                <Icon name={icon} rawSize={s(22)} color={tint} />
              </View>
              <Text
                numberOfLines={1}
                size={11}
                color={active ? theme['c-primary-font-active'] : theme['c-font']}
                style={{ marginTop: s(6), fontSize: s(11) }}
              >
                {label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <SubPanel ref={speedRef} title="变速变调" height={SPEED_PANEL_HEIGHT}>
        <SettingPlaybackRate />
      </SubPanel>
      <SubPanel ref={volumeRef} title="音量" height={VOLUME_PANEL_HEIGHT}>
        <SettingVolume />
      </SubPanel>
      <SubPanel ref={equalizerRef} title="均衡器" height={equalizerHeight}>
        <Equalizer showTitle={false} />
      </SubPanel>
      <TimeoutExitEditModal ref={timerModalRef} timeInfo={timeInfo} />
    </>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  item: {
    flex: 1,
    alignItems: 'center',
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default QuickActions
