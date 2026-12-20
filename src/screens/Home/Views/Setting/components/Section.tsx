import {
  createContext,
  memo,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { StyleSheet, Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface } from '@/store/theme/hook'
import settingAction from '@/store/setting/action'
import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'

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
  radius?: number
}

interface SectionCardProps {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  containerStyle?: StyleProp<ViewStyle>
  accent?: boolean
  radius?: number
}

const HEAD_H = 62

const FoldMark = memo(
  ({ expanded, color, accent }: { expanded: boolean; color: string; accent: string }) => {
    const { s } = useAk()

    return (
      <View
        style={{
          width: s(18),
          height: s(18),
          borderRadius: s(18) / 2,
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
        {expanded ? null : (
          <View
            style={{
              position: 'absolute',
              width: s(1.5),
              height: s(9),
              backgroundColor: color,
            }}
          />
        )}
      </View>
    )
  }
)

export const SectionCard = ({ children, contentStyle, containerStyle, radius }: SectionCardProps) => {
  const { s } = useAk()
  const surface = useSurface()
  const flat = useContext(SectionFlatContext)

  if (flat) {
    return <View style={[styles.container, containerStyle, contentStyle]}>{children}</View>
  }

  return (
    <View style={[styles.container, containerStyle]}>
      <View
        style={{
          backgroundColor: surface.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: surface.border,
          borderRadius: s(radius ?? 11),
          overflow: 'hidden',
        }}
      >
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  )
}

export default memo(
  ({
    title,
    index,
    count,
    children,
    showTitle = true,
    sectionId,
    right,
    defaultExpanded = true,
    radius,
  }: Props) => {
    const { ak, s } = useAk()
    const expandedStatus = useSettingValue('common.sectionExpandedStatus')
    const collapsible = sectionId != null
    const forceExpanded = useContext(SectionDefaultExpandedContext)
    const [expanded, setExpanded] = useState(() =>
      forceExpanded ? true : sectionId ? (expandedStatus[sectionId] ?? defaultExpanded) : true
    )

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

    const toggleExpanded = () => {
      if (!sectionId) return
      const next = !expanded
      setExpanded(next)
      settingAction.updateSetting({
        'common.sectionExpandedStatus': { ...expandedStatus, [sectionId]: next },
      })
    }

    if (!showTitle) return <View>{children}</View>

    return (
      <SectionCard radius={radius}>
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

        {expanded ? <View>{children}</View> : null}
      </SectionCard>
    )
  }
)

const styles = StyleSheet.create({
  container: {
    marginBottom: 11,
  },
})
