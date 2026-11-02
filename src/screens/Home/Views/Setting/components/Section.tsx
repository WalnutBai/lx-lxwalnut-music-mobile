import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  /*
    设置卡片面：与侧栏方框 / 播放列表 / 下载卡片同一个 `useSurface()`。
    原来直接用 `c-surface`（主题里写死的 22% 黑实色面），在壁纸主题下和侧栏的
    玻璃纱差一档，整页看起来比侧栏暗（2026-11-03 用户对比截图）。
  */
  const surface = useSurface()

  return (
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
  )
}

export default ({ title, children, showTitle = true, sectionId }: Props) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const collapsible = sectionId != null
  const [expanded, setExpanded] = useState(() =>
    sectionId ? (expandedStatus[sectionId] ?? true) : true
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

  /*
    ⚠️ 2026-11-03：上一轮误以为「设置页自带背景」，把这里的面删了 —— 用户随后澄清是**下载页**的问题。
    现在恢复分组卡片（`SectionCard` 的玻璃面），设置页保持原样。
  */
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
            <SvgIcon
              name="collapse"
              rawSize={s(16)}
              color={theme['c-font-label']}
            />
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
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontWeight: '600',
    flex: 1,
  },
})
