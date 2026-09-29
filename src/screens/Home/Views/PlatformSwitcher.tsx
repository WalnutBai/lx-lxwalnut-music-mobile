import { memo, useMemo, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import ThemedCard from '@/components/common/ThemedCard'
import { setNavActiveId } from '@/core/common'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import {
  type PlatformAccountId,
  type PlatformCookieStatus,
  usePlatformAccount,
} from '@/core/platformAccount'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

type Platform = PlatformAccountId

type SwitcherItem =
  | { id: Platform; title: string; navId: string; icon: string; type: 'platform' }
  | { id: 'mylist'; title: string; navId: string; icon: string; type: 'mylist' }

const platformItems: SwitcherItem[] = [
  { id: 'tx', title: 'QQ音乐', navId: 'nav_tx_playlist', icon: 'platform-qq', type: 'platform' },
  {
    id: 'wy',
    title: '网易云',
    navId: 'nav_my_playlist',
    icon: 'platform-netease',
    type: 'platform',
  },
  {
    id: 'kg',
    title: '酷狗音乐',
    navId: 'nav_kg_playlist',
    icon: 'platform-kugou',
    type: 'platform',
  },
]

const mylistItem: SwitcherItem = {
  id: 'mylist',
  title: '我的列表',
  navId: 'nav_love',
  icon: 'music-list',
  type: 'mylist',
}

const COOKIE_KEYS: Partial<Record<Platform, string>> = {
  wy: 'common.wy_cookie',
  tx: 'common.tx_cookie',
  kg: 'common.kg_cookie',
}

const STATUS_TEXT: Record<PlatformCookieStatus, string> = {
  loggedOut: '未登录',
  unchecked: 'Cookie待检查',
  checking: '正在检查Cookie…',
  valid: 'Cookie有效',
  expired: 'Cookie已过期',
  error: 'Cookie检查失败',
}

const PlatformCard = memo(
  ({
    item,
    selected,
    onSelect,
    cardWidth,
    pageScale,
  }: {
    item: SwitcherItem
    selected: boolean
    onSelect: (item: SwitcherItem) => void
    cardWidth: string
    pageScale: number
  }) => {
    const theme = useTheme()
    const s = (size: number) => Math.round(size * pageScale)
    const si = (size: number) => Math.round(getIconSize(size) * pageScale)
    const st = (size: number) => Math.round(setSpText(size) * pageScale)

    return (
      <ThemedCard
        style={[styles.platformCard, { width: cardWidth, marginBottom: s(8) }]}
        contentStyle={[
          styles.platformCardSurface,
          { height: s(72), borderRadius: s(12), borderColor: theme['c-border-background'] },
        ]}
      >
        <TouchableOpacity
          style={[styles.platformButton, { height: s(72), gap: s(7) }]}
          onPress={() => onSelect(item)}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`切换到${item.title}`}
          accessibilityState={{ selected }}
        >
          <SvgIcon name={item.icon} rawSize={si(22)} />
          <Text
            size={14}
            weight={selected ? '600' : undefined}
            color={selected ? theme['c-primary'] : theme['c-font']}
            numberOfLines={1}
            style={{ fontSize: st(14) }}
          >
            {item.title}
          </Text>
        </TouchableOpacity>
      </ThemedCard>
    )
  }
)

export default memo(({ active }: { active: Platform | 'mylist' }) => {
  const theme = useTheme()
  const [expanded, setExpanded] = useState(false)
  const animation = useRef(new Animated.Value(0)).current
  const uiLayout = useSettingValue('list.uiLayout')
  const { width } = useWindowSize()

  // 与 OnlinePlaylistCard 同一页缩放（阻尼版 getPageScaleSoft，基准 869dp），
  // 手机恒为 1；全量放大被反馈过大，只取超出部分的一半
  const pageScale = getPageScaleSoft(width)
  const s = (size: number) => Math.round(size * pageScale)
  const si = (size: number) => Math.round(getIconSize(size) * pageScale)
  const st = (size: number) => Math.round(setSpText(size) * pageScale)

  const allItems = useMemo(() => {
    if (uiLayout === 'v3') return [mylistItem, ...platformItems]
    return platformItems
  }, [uiLayout])

  const activeItem = allItems.find((item) => item.id === active) ?? allItems[0]

  const isMylist = activeItem.type === 'mylist'
  const cookieKey = isMylist ? null : COOKIE_KEYS[activeItem.id as Platform]
  const cookie = useSettingValue(cookieKey ?? '')
  const { profile, status } = usePlatformAccount(
    isMylist ? 'wy' : (activeItem.id as Platform),
    cookie
  )
  const accountSubtitle = isMylist
    ? '我的歌单和收藏'
    : profile?.name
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

  const select = (item: SwitcherItem) => {
    setExpanded(false)
    animation.stopAnimation()
    animation.setValue(0)
    setNavActiveId(item.navId as any)
  }

  return (
    <View>
      <View style={[styles.titleBar, { minHeight: s(72) }]}>
        <TouchableOpacity
          style={styles.titleBlock}
          onPress={toggle}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`切换音乐平台，当前${activeItem.title}`}
          accessibilityState={{ expanded }}
        >
          <View style={[styles.titleLine, { gap: s(8) }]}>
            <Text size={20} weight="600" style={{ fontSize: st(20) }}>
              {activeItem.title}
            </Text>
            <SvgIcon name="platform-switch" rawSize={si(20)} color={theme['c-primary']} />
          </View>
          <Text
            size={13}
            color={theme['c-font-label']}
            style={[styles.titleMeta, { marginTop: s(3), fontSize: st(13) }]}
            numberOfLines={1}
          >
            {accountSubtitle}
          </Text>
        </TouchableOpacity>
        {isMylist ? (
          <SvgIcon name="music-list" rawSize={si(28)} color={theme['c-primary']} />
        ) : profile?.avatar ? (
          <Image
            url={profile.avatar}
            style={[styles.avatar, { width: s(40), height: s(40), borderRadius: s(20) }]}
          />
        ) : (
          <SvgIcon name={activeItem.icon} rawSize={si(28)} color={theme['c-primary']} />
        )}
      </View>

      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        style={{
          height: animation.interpolate({
            inputRange: [0, 1],
            outputRange: [0, (uiLayout === 'v3' ? 160 : 80) * pageScale],
          }),
          opacity: animation,
          overflow: 'hidden',
        }}
      >
        <View style={[styles.platformList, { paddingBottom: s(12) }]}>
          {allItems.map((item) => {
            const selected = item.id === active
            return (
              <PlatformCard
                key={item.id}
                item={item}
                selected={selected}
                onSelect={select}
                cardWidth={uiLayout === 'v3' ? '48%' : '31.5%'}
                pageScale={pageScale}
              />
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
    paddingHorizontal: 12,
  },
  titleBlock: { flex: 1, marginRight: 12 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleMeta: { marginTop: 3 },
  platformList: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  platformCard: { width: '48%', marginBottom: 8 },
  platformCardSurface: {
    height: 72,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
  },
  platformButton: {
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 8,
  },
  avatar: { width: 40, height: 40, borderRadius: 20 },
})
