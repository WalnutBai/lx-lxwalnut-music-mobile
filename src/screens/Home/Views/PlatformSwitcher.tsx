import { memo, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { setNavActiveId } from '@/core/common'
import { useTheme } from '@/store/theme/hook'

type Platform = 'tx' | 'wy' | 'kg'

const platforms = [
  { id: 'tx', title: 'QQ音乐', navId: 'nav_tx_playlist' },
  { id: 'wy', title: '网易云', navId: 'nav_my_playlist' },
  { id: 'kg', title: '酷狗音乐', navId: 'nav_kg_playlist' },
] as const

export default memo(({ active, subtitle }: { active: Platform; subtitle: string }) => {
  const theme = useTheme()
  const [expanded, setExpanded] = useState(false)
  const [contentHeight, setContentHeight] = useState(0)
  const animation = useRef(new Animated.Value(0)).current
  const activePlatform = platforms.find((platform) => platform.id === active)!

  const toggle = () => {
    const nextExpanded = !expanded
    setExpanded(nextExpanded)
    Animated.timing(animation, {
      toValue: nextExpanded ? 1 : 0,
      duration: 250,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start()
  }

  const select = (platform: (typeof platforms)[number]) => {
    if (platform.id === active) {
      toggle()
      return
    }
    setExpanded(false)
    animation.setValue(0)
    setNavActiveId(platform.navId)
  }

  return (
    <View>
      <TouchableOpacity
        style={styles.titleBar}
        onPress={toggle}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel={`切换音乐平台，当前${activePlatform.title}`}
        accessibilityState={{ expanded }}
      >
        <View style={styles.titleBlock}>
          <View style={styles.titleLine}>
            <Text size={20} weight="600">
              {activePlatform.title}
            </Text>
            <SvgIcon name="platform-switch" size={20} color={theme['c-primary']} />
          </View>
          <Text size={13} color={theme['c-font-label']} style={styles.titleMeta} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <SvgIcon name="music-list" size={28} color={theme['c-primary']} />
      </TouchableOpacity>

      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        style={{
          height: animation.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] }),
          opacity: animation,
          overflow: 'hidden',
        }}
      >
        <View
          onLayout={(event) => setContentHeight(event.nativeEvent.layout.height)}
          style={styles.platformList}
        >
          {platforms.map((platform) => {
            const selected = platform.id === active
            return (
              <TouchableOpacity
                key={platform.id}
                style={[
                  styles.platformCard,
                  {
                    borderColor: selected ? theme['c-primary'] : theme['c-border-background'],
                    backgroundColor: selected
                      ? theme['c-primary-background-hover']
                      : theme['c-primary-light-400-alpha-600'],
                  },
                ]}
                onPress={() => select(platform)}
                activeOpacity={0.72}
                accessibilityRole="button"
                accessibilityLabel={`切换到${platform.title}`}
                accessibilityState={{ selected }}
              >
                <SvgIcon
                  name="music-list"
                  size={22}
                  color={selected ? theme['c-primary'] : theme['c-font-label']}
                />
                <Text
                  size={14}
                  weight={selected ? '600' : undefined}
                  color={selected ? theme['c-primary'] : theme['c-font']}
                  numberOfLines={1}
                >
                  {platform.title}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  titleBar: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  titleBlock: { flex: 1, marginRight: 12 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleMeta: { marginTop: 3 },
  platformList: {
    position: 'absolute',
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  platformCard: {
    width: '31.5%',
    minHeight: 72,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 8,
  },
})
