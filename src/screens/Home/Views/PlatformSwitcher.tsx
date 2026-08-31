import { memo, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import ThemedCard from '@/components/common/ThemedCard'
import { setNavActiveId } from '@/core/common'
import {
  type PlatformAccountId,
  type PlatformCookieStatus,
  usePlatformAccount,
} from '@/core/platformAccount'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

type Platform = PlatformAccountId

const platforms = [
  { id: 'tx', title: 'QQ音乐', navId: 'nav_tx_playlist', icon: 'platform-netease' },
  { id: 'wy', title: '网易云', navId: 'nav_my_playlist', icon: 'platform-qq' },
  { id: 'kg', title: '酷狗音乐', navId: 'nav_kg_playlist', icon: 'platform-kugou' },
] as const

const COOKIE_KEYS = {
  wy: 'common.wy_cookie',
  tx: 'common.tx_cookie',
  kg: 'common.kg_cookie',
} as const

const STATUS_TEXT: Record<PlatformCookieStatus, string> = {
  loggedOut: '未登录',
  unchecked: 'Cookie待检查',
  checking: '正在检查Cookie…',
  valid: 'Cookie有效',
  expired: 'Cookie已过期',
  error: 'Cookie检查失败',
}

export default memo(({ active }: { active: Platform; subtitle?: string }) => {
  const theme = useTheme()
  const cookie = useSettingValue(COOKIE_KEYS[active])
  const { profile, status } = usePlatformAccount(active, cookie)
  const [expanded, setExpanded] = useState(false)
  const animation = useRef(new Animated.Value(0)).current
  const activePlatform = platforms.find((platform) => platform.id === active) ?? platforms[1]
  const accountSubtitle = profile?.name
    ? `${profile.name} · ${STATUS_TEXT[status]}`
    : STATUS_TEXT[status]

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
    setExpanded(false)
    animation.stopAnimation()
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
            {accountSubtitle}
          </Text>
        </View>
        <SvgIcon name="music-list" size={28} color={theme['c-primary']} />
      </TouchableOpacity>

      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        style={{
          height: animation.interpolate({ inputRange: [0, 1], outputRange: [0, 84] }),
          opacity: animation,
          overflow: 'hidden',
        }}
      >
        <View style={styles.platformList}>
          {platforms.map((platform) => {
            const selected = platform.id === active
            return (
              <ThemedCard
                key={platform.id}
                style={styles.platformCard}
                contentStyle={[
                  styles.platformCardSurface,
                  { borderColor: theme['c-border-background'] },
                ]}
              >
                <TouchableOpacity
                  style={styles.platformButton}
                  onPress={() => select(platform)}
                  activeOpacity={0.72}
                  accessibilityRole="button"
                  accessibilityLabel={`切换到${platform.title}`}
                  accessibilityState={{ selected }}
                >
                  <SvgIcon name={platform.icon} size={platform.id === 'tx' ? 28.6 : 22} />
                  <Text
                    size={14}
                    weight={selected ? '600' : undefined}
                    color={selected ? theme['c-primary'] : theme['c-font']}
                    numberOfLines={1}
                  >
                    {platform.title}
                  </Text>
                </TouchableOpacity>
              </ThemedCard>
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
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  platformCard: { width: '31.5%', marginBottom: 0 },
  platformCardSurface: {
    minHeight: 72,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
  },
  platformButton: {
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 8,
  },
})
