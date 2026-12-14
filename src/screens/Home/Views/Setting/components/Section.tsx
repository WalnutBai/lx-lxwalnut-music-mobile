import {
  createContext,
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { StyleSheet, Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface } from '@/store/theme/hook'
import settingAction from '@/store/setting/action'
import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'
import { useEnterAnimStyle } from './EnterAnim'

export const SectionFlatContext = createContext(false)

export const SectionDefaultExpandedContext = createContext(false)

interface SectionCountRegistry {
  ids: Set<number>
  listeners: Set<() => void>
}

const settingSectionRegistry: SectionCountRegistry = {
  ids: new Set(),
  listeners: new Set(),
}

const SectionCountContext = createContext<SectionCountRegistry | null>(null)

const notifySectionCount = (registry: SectionCountRegistry) => {
  registry.listeners.forEach((listener) => listener())
}

const subscribeSettingSectionCount = (listener: () => void) => {
  settingSectionRegistry.listeners.add(listener)
  return () => {
    settingSectionRegistry.listeners.delete(listener)
  }
}

const getSettingSectionCount = () => settingSectionRegistry.ids.size

export const useSettingSectionCount = () =>
  useSyncExternalStore(subscribeSettingSectionCount, getSettingSectionCount, getSettingSectionCount)

export const SettingSectionCountProvider = ({ children }: { children: ReactNode }) => (
  <SectionCountContext.Provider value={settingSectionRegistry}>
    {children}
  </SectionCountContext.Provider>
)

let nextSectionInstance = 0

interface Props {
  title: string
  titleEn?: string
  index?: string
  count?: number | string
  right?: ReactNode
  children: ReactNode | ReactNode[]
  sectionId?: keyof LX.AppSetting['common.sectionExpandedStatus']
  showTitle?: boolean
  contentInset?: boolean
  defaultExpanded?: boolean
}

interface SectionCardProps {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  containerStyle?: StyleProp<ViewStyle>
  accent?: boolean
}

const HEAD_H = 62

const FoldMark = memo(
  ({ expanded, color, accent }: { expanded: boolean; color: string; accent: string }) => {
    const { s } = useAk()
    const v = useSharedValue(expanded ? 0 : 1)

    useEffect(() => {
      v.value = withTiming(expanded ? 0 : 1, { duration: 150 })
    }, [expanded, v])

    const vertical = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }))

    return (
      <View
        style={{
          width: s(18),
          height: s(18),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: expanded ? accent : color,
          backgroundColor: expanded ? accent : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            position: 'absolute',
            width: s(9),
            height: s(1.5),
            backgroundColor: expanded ? '#ffffff' : color,
          }}
        />
        <Animated.View
          style={[
            { width: s(1.5), height: s(9), backgroundColor: expanded ? '#ffffff' : color },
            vertical,
          ]}
        />
      </View>
    )
  }
)

export const SectionCard = ({ children, contentStyle, containerStyle }: SectionCardProps) => {
  const { s } = useAk()
  const surface = useSurface()
  const flat = useContext(SectionFlatContext)
  const enterAnim = useEnterAnimStyle()

  if (flat) {
    return (
      <Animated.View style={enterAnim}>
        <View style={[styles.container, containerStyle, contentStyle]}>{children}</View>
      </Animated.View>
    )
  }

  return (
    <Animated.View style={[enterAnim, styles.container, containerStyle]}>
      <View
        style={{
          backgroundColor: surface.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: surface.border,
          borderRadius: s(11),
          overflow: 'hidden',
        }}
      >
        <View style={contentStyle}>{children}</View>
      </View>
    </Animated.View>
  )
}

export default memo(
  ({
    title,
    titleEn,
    index,
    count,
    children,
    showTitle = true,
    sectionId,
    right,
    defaultExpanded = true,
  }: Props) => {
    const { ak, s } = useAk()
    const expandedStatus = useSettingValue('common.sectionExpandedStatus')
    const collapsible = sectionId != null
    const forceExpanded = useContext(SectionDefaultExpandedContext)
    const [expanded, setExpanded] = useState(() =>
      forceExpanded ? true : sectionId ? (expandedStatus[sectionId] ?? defaultExpanded) : true
    )
    const [settled, setSettled] = useState(expanded)

    const countRegistry = useContext(SectionCountContext)
    useEffect(() => {
      if (!countRegistry || !showTitle) return
      const id = ++nextSectionInstance
      countRegistry.ids.add(id)
      notifySectionCount(countRegistry)
      return () => {
        countRegistry.ids.delete(id)
        notifySectionCount(countRegistry)
      }
    }, [countRegistry, showTitle])

    const progress = useSharedValue(expanded ? 1 : 0)
    const contentH = useSharedValue(0)

    useEffect(() => {
      if (expanded) {
        progress.value = withTiming(
          1,
          { duration: 260, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(setSettled)(true)
          }
        )
        return
      }
      setSettled(false)
      progress.value = withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) })
    }, [expanded, progress])

    const bodyStyle = useAnimatedStyle(() => ({
      height: progress.value * Math.max(0, contentH.value),
      overflow: 'hidden',
    }))

    const toggleExpanded = () => {
      if (!sectionId) return
      const next = !expanded
      if (!next) setSettled(false)
      setExpanded(next)
      settingAction.updateSetting({
        'common.sectionExpandedStatus': { ...expandedStatus, [sectionId]: next },
      })
    }

    if (!showTitle) return <View>{children}</View>

    return (
      <SectionCard>
        <Pressable
          onPress={toggleExpanded}
          disabled={!collapsible}
          style={{
            height: s(HEAD_H),
            flexDirection: 'row',
            alignItems: 'center',
            paddingLeft: s(14),
            paddingRight: s(14),
            gap: s(12),
          }}
          accessibilityRole={collapsible ? 'button' : undefined}
          accessibilityState={collapsible ? { expanded } : undefined}
        >
          {index ? (
            <Text
              size={11}
              color={ak.fgSubtle}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                fontSize: s(11),
                letterSpacing: s(11) * 0.12,
              }}
            >
              {index}
            </Text>
          ) : null}
          <View style={{ flexShrink: 1 }}>
            <Text
              size={17}
              color={ak.fg}
              numberOfLines={1}
              style={{ fontWeight: '800', letterSpacing: s(17) * 0.01 }}
            >
              {title}
            </Text>
            {titleEn ? (
              <Text
                size={9}
                color={ak.fgMuted}
                numberOfLines={1}
                style={{
                  marginTop: s(3),
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(9) * 0.16,
                  textTransform: 'uppercase',
                }}
              >
                {titleEn}
              </Text>
            ) : null}
          </View>
          <View style={{ flex: 1 }} />
          {count != null ? (
            <Text
              size={10}
              color={ak.fgSubtle}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                fontSize: s(10),
                letterSpacing: s(10) * 0.1,
              }}
            >
              {typeof count === 'number' ? String(count).padStart(2, '0') : count}
            </Text>
          ) : null}
          {right ? <View style={{ marginLeft: s(8), flexShrink: 0 }}>{right}</View> : null}
          {collapsible ? (
            <FoldMark expanded={expanded} color={ak.fgMuted} accent={ak.accent} />
          ) : null}
        </Pressable>

        <Animated.View style={[styles.body, settled ? null : bodyStyle]}>
          <View
            collapsable={false}
            style={settled ? null : styles.measureLayer}
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height
              if (h > 0 && Math.abs(h - contentH.value) > 1) contentH.value = h
            }}
          >
            {children}
          </View>
        </Animated.View>
      </SectionCard>
    )
  }
)

const styles = StyleSheet.create({
  container: {
    marginBottom: 11,
  },
  body: {
    overflow: 'hidden',
  },
  measureLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
})
