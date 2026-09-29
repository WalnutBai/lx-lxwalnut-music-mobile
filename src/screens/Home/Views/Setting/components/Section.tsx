import { useCallback, useState, useEffect, useRef, useMemo } from 'react'
import type { ReactNode } from 'react'
import { View, TouchableOpacity, Animated } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import Text from '@/components/common/Text'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { SvgIcon } from '@/components/common/SvgIcon'

interface Props {
  title: string
  children: ReactNode | ReactNode[]
  sectionId: keyof LX.AppSetting['common.sectionExpandedStatus']
  /** 为 false 时只渲染内容、不渲染标题头与折叠箭头（用于被合并进父面板时） */
  showTitle?: boolean
}

interface SectionCardProps {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
}
const adjustColorOpacity = (color: string, opacity: number) => {
  const rgbaMatch = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1])
    const g = parseInt(rgbaMatch[2])
    const b = parseInt(rgbaMatch[3])
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const rgbMatch = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1])
    const g = parseInt(rgbMatch[2])
    const b = parseInt(rgbMatch[3])
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const hexMatch = color.match(/#([0-9a-fA-F]{6})/)
  if (hexMatch) {
    const r = parseInt(hexMatch[1].slice(0, 2), 16)
    const g = parseInt(hexMatch[1].slice(2, 4), 16)
    const b = parseInt(hexMatch[1].slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const hexMatch3 = color.match(/#([0-9a-fA-F]{3})/)
  if (hexMatch3) {
    const r = parseInt(hexMatch3[1][0] + hexMatch3[1][0], 16)
    const g = parseInt(hexMatch3[1][1] + hexMatch3[1][1], 16)
    const b = parseInt(hexMatch3[1][2] + hexMatch3[1][2], 16)
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  return color
}

export const SectionCard = ({ children, contentStyle }: SectionCardProps) => {
  const theme = useTheme()
  const sectionOpacity = useSettingValue('theme.sectionOpacity')

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.contentContainer,
          { backgroundColor: adjustColorOpacity(theme['c-main-background'], sectionOpacity) },
          contentStyle,
        ]}
      >
        {children}
      </View>
    </View>
  )
}

export default ({ title, children, sectionId, showTitle = true }: Props) => {
  const theme = useTheme()
  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  // 阻尼页缩放（见 getPageScaleSoft）：手机 k=1 逐像素不变，大屏 ≈1.45。
  // 标题字体 setSpText×k 突破 1.3 封顶、间距 ×k、折叠图标 getIconSize×k
  // （rawSize 跳过内部 scaleSizeW），修正大屏「标题小、留处大」的失衡
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)
  const st = (v: number) => Math.round(setSpText(v) * k)

  const initialExpanded = expandedStatus[sectionId] ?? true

  const rotateAnimRef = useRef(new Animated.Value(initialExpanded ? 0 : 1))
  const rotateInterpolate = useMemo(
    () =>
      rotateAnimRef.current.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
      }),
    []
  )

  const isInitializedRef = useRef(false)

  const [expanded, setExpanded] = useState(initialExpanded)

  useEffect(() => {
    if (isInitializedRef.current) return
    isInitializedRef.current = true
    const storedValue = expandedStatus[sectionId] ?? true
    if (storedValue !== expanded) setExpanded(storedValue)
  }, [])

  useEffect(() => {
    Animated.spring(rotateAnimRef.current, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded])

  const toggleExpanded = useCallback(() => {
    const newExpanded = !expanded
    setExpanded(newExpanded)
    const newStatus = { ...expandedStatus, [sectionId]: newExpanded }
    settingAction.updateSetting({ 'common.sectionExpandedStatus': newStatus })
  }, [expandedStatus, sectionId, expanded])

  if (!showTitle) return <View>{children}</View>

  return (
    <SectionCard>
      <TouchableOpacity
        style={[styles.titleContainer, { marginBottom: s(14) }]}
        onPress={toggleExpanded}
        activeOpacity={0.7}
      >
        <Text
          style={{
            ...styles.title,
            borderLeftColor: theme['c-primary'],
            borderLeftWidth: s(5),
            paddingLeft: s(12),
            fontSize: st(16),
          }}
          size={16}
        >
          {title}
        </Text>
        <View style={styles.iconContainer}>
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon
              name="collapse"
              rawSize={Math.round(getIconSize(18) * k)}
              color={theme['c-font-label']}
            />
          </Animated.View>
        </View>
      </TouchableOpacity>
      {expanded ? <View>{children}</View> : null}
    </SectionCard>
  )
}

const styles = createStyle({
  // 分区间隙走与文字同档的 1.3 封顶缩放（getIconSize）：scaleSizeH 上限 3.1
  // 且再乘应用内字体倍率，大 dp 宽设备上分区间隙会被放到远超内容增速的
  // 空旷程度，观感与手机版割裂
  container: {
    marginBottom: getIconSize(12),
  },
  contentContainer: {
    borderRadius: getIconSize(16),
    // 水平内边距走与文字同档的 1.3 封顶缩放：原来误用 scaleSizeH（高度比例
    // 且上限 3.1），大 dp 宽设备上会把卡片内部宽度挤占导致文字截断
    paddingHorizontal: getIconSize(12),
    paddingVertical: getIconSize(14),
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
  titleContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    borderLeftWidth: 5,
    paddingLeft: 12,
    fontWeight: '600',
    flex: 1,
  },
  iconContainer: { paddingHorizontal: 8 },
})
