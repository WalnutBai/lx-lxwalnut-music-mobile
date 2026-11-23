import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Animated, StyleSheet, TouchableOpacity, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useEnterAnimStyle } from './EnterAnim'

export const SectionFlatContext = createContext(false)

export const SectionDefaultExpandedContext = createContext(false)

interface Props {
  title: string
  children: ReactNode | ReactNode[]
  sectionId?: keyof LX.AppSetting['common.sectionExpandedStatus']
  showTitle?: boolean
  contentInset?: boolean
}

interface SectionCardProps {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  containerStyle?: StyleProp<ViewStyle>
}
export const SectionCard = ({ children, contentStyle, containerStyle }: SectionCardProps) => {
  const surface = useSurface()

  const flat = useContext(SectionFlatContext)
  const enterAnim = useEnterAnimStyle()

  if (flat) {
    return (
      <Animated.View style={enterAnim}>
        <View style={[styles.container, containerStyle, styles.contentFlat, contentStyle]}>
          {children}
        </View>
      </Animated.View>
    )
  }

  return (
    <Animated.View style={enterAnim}>
      <View style={[styles.container, containerStyle]}>
        <View
          style={[
            styles.contentContainer,
            {
              backgroundColor: surface.surface,
              borderColor: surface.border,
            },
            contentStyle,
          ]}
        >
          {children}
        </View>
      </View>
    </Animated.View>
  )
}

export default ({ title, children, showTitle = true, sectionId }: Props) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const collapsible = sectionId != null

  const forceExpanded = useContext(SectionDefaultExpandedContext)
  const [expanded, setExpanded] = useState(() =>
    forceExpanded ? true : sectionId ? (expandedStatus[sectionId] ?? true) : true
  )
  const rotate = useRef(new Animated.Value(expanded ? 0 : 1)).current
  const rotateInterpolate = useMemo(
    () =>
      rotate.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
      }),
    [rotate]
  )

  useEffect(() => {
    if (!collapsible) return
    Animated.spring(rotate, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded, collapsible, rotate])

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
    <SectionCard>
      <TouchableOpacity
        style={[styles.titleContainer, { marginBottom: s(10) }]}
        onPress={toggleExpanded}
        disabled={!collapsible}
        activeOpacity={0.7}
        accessibilityRole={collapsible ? 'button' : undefined}
        accessibilityState={collapsible ? { expanded } : undefined}
      >
        <Text
          style={{
            ...styles.title,
            borderLeftColor: theme['c-primary'],
            borderLeftWidth: s(5),
            paddingLeft: s(12),
            color: theme['c-font'],
          }}
          size={15}
        >
          {title}
        </Text>
        {collapsible ? (
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon name="collapse" rawSize={s(16)} color={theme['c-font-label']} />
          </Animated.View>
        ) : null}
      </TouchableOpacity>
      {expanded ? <View>{children}</View> : null}
    </SectionCard>
  )
}

const styles = createStyle({
  container: {
    marginBottom: getIconSize(12),
  },
  contentContainer: {
    borderRadius: getIconSize(10),
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: getIconSize(12),
    paddingVertical: getIconSize(14),
    overflow: 'hidden',
  },

  contentFlat: {
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontWeight: '600',
    flex: 1,
  },
})
