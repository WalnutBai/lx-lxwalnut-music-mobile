import { useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import SubPanel, { hideSubPanelParent, type SubPanelType } from './SubPanel'
import { showEqualizerPopup } from '@/screens/PlayDetail/components/EqualizerPopup'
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

const QuickActions = () => {
  const theme = useTheme()
  // 卡片面统一走 surface（同侧栏 / 设置页）
  const surface = useSurface()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const scale = getPageScaleSoft(windowWidth)
  const s = (value: number) => Math.round(value * scale)

  const speedRef = useRef<SubPanelType>(null)
  const volumeRef = useRef<SubPanelType>(null)
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const timeInfo = useTimeInfo()

  const handlePress = (key: ActionKey) => {
    switch (key) {
      case 'speed':
        speedRef.current?.show()
        break
      case 'volume':
        volumeRef.current?.show()
        break
      case 'equalizer':
        /*
          均衡器 = 独立弹窗（挂在播放页按钮区，不在本弹窗子树里）。
          先收起本弹窗再打开——否则本弹窗收起时会把它一起卸载（瞬间消失）。
        */
        hideSubPanelParent()
        showEqualizerPopup()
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
            backgroundColor: surface.surface,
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
