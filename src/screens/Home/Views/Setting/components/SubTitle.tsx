import { memo, useCallback, useEffect, useState } from 'react'

import { View, Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import { useAk } from '../prts/useAk'
import { AK_DUR, AK_SHAPE } from '../prts/tokens'

interface Props {
  title: string
  titleEn?: string
  children?: React.ReactNode | React.ReactNode[]
  collapsible?: boolean
  sectionId?: keyof LX.AppSetting['common.sectionExpandedStatus']
  right?: React.ReactNode
}

const FoldMark = memo(({ expanded, color }: { expanded: boolean; color: string }) => {
  const { s } = useAk()
  const v = useSharedValue(expanded ? 0 : 1)

  useEffect(() => {
    v.value = withTiming(expanded ? 0 : 1, { duration: AK_DUR.fast })
  }, [expanded, v])

  const vertical = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }))

  return (
    <View style={{ width: s(10), height: s(10), alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: s(10), height: s(2), backgroundColor: color }} />
      <Animated.View style={[{ width: s(10), height: s(2), backgroundColor: color }, vertical]} />
    </View>
  )
})

export default memo(({ title, titleEn, children, collapsible = false, sectionId, right }: Props) => {
  const { ak, s } = useAk()
  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const [expanded, setExpanded] = useState(() =>
    sectionId ? (expandedStatus[sectionId] ?? true) : true
  )

  const toggleExpanded = useCallback(() => {
    if (!sectionId || !collapsible) return
    const next = !expanded
    setExpanded(next)
    settingAction.updateSetting({
      'common.sectionExpandedStatus': { ...expandedStatus, [sectionId]: next },
    })
  }, [collapsible, expandedStatus, sectionId, expanded])

  const head = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderLeftWidth: s(AK_SHAPE.barLg),
        borderLeftColor: ak.accent,
        marginLeft: s(12),
        marginRight: s(12),
        paddingLeft: s(10),
        paddingRight: collapsible ? s(2) : 0,
        marginTop: s(16),
        marginBottom: s(8),
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          size={16}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '800', letterSpacing: s(16) * 0.01 }}
        >
          {title}
        </Text>
        {titleEn ? (
          <Text
            size={10}
            color={ak.fgMuted}
            numberOfLines={1}
            style={{
              marginTop: s(2),
              letterSpacing: s(10) * 0.14,
              textTransform: 'uppercase',
              fontWeight: '700',
            }}
          >
            {titleEn}
          </Text>
        ) : null}
      </View>
      {right}
      {collapsible ? (
        <View style={{ marginLeft: s(10) }}>
          <FoldMark expanded={expanded} color={ak.fgMuted} />
        </View>
      ) : null}
    </View>
  )

  return (
    <View style={{ marginBottom: s(4) }}>
      {collapsible ? (
        <Pressable onPress={toggleExpanded} accessibilityRole="button" accessibilityState={{ expanded }}>
          {head}
        </Pressable>
      ) : (
        head
      )}
      {expanded ? children : null}
    </View>
  )
})
