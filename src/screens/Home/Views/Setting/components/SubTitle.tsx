import { memo, useCallback, useState } from 'react'

import { View, Pressable } from 'react-native'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import { useAk } from '../prts/useAk'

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

  return (
    <View style={{ width: s(10), height: s(10), alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: s(10), height: s(2), backgroundColor: color }} />
      {expanded ? null : (
        <View style={{ position: 'absolute', width: s(2), height: s(10), backgroundColor: color }} />
      )}
    </View>
  )
})

export default memo(({ title, children, collapsible = false, sectionId, right }: Props) => {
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
        marginLeft: s(12),
        marginRight: s(12),
        paddingLeft: s(10),
        paddingRight: collapsible ? s(2) : 0,
        marginTop: s(8),
        marginBottom: s(4),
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
