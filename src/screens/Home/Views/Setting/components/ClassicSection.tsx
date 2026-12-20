import { memo, useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useSurface } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import { useAk } from '../prts/useAk'

interface Props {
  title: string
  children: ReactNode | ReactNode[]
  sectionId?: keyof LX.AppSetting['common.sectionExpandedStatus']
}

export default memo(({ title, children, sectionId }: Props) => {
  const { ak, s } = useAk()
  const surface = useSurface()
  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const collapsible = sectionId != null
  const [expanded, setExpanded] = useState(() =>
    sectionId ? (expandedStatus[sectionId] ?? true) : true
  )

  useEffect(() => {
    if (!sectionId) return
    const stored = expandedStatus[sectionId]
    if (stored != null) setExpanded(stored)
  }, [sectionId, expandedStatus])

  const toggle = () => {
    if (!sectionId) return
    const next = !expanded
    setExpanded(next)
    settingAction.updateSetting({
      'common.sectionExpandedStatus': { ...expandedStatus, [sectionId]: next },
    })
  }

  const header = (
    <>
      <Text
        size={15}
        color={ak.fg}
        numberOfLines={1}
        style={{
          flex: 1,
          fontWeight: '600',
          borderLeftWidth: s(5),
          borderLeftColor: ak.accent,
          paddingLeft: s(12),
        }}
      >
        {title}
      </Text>
      {collapsible ? (
        <View style={{ transform: [{ rotate: expanded ? '0deg' : '180deg' }] }}>
          <SvgIcon name="collapse" rawSize={s(16)} color={ak.fgSecondary} />
        </View>
      ) : null}
    </>
  )

  return (
    <View
      style={{
        marginBottom: s(8),
        borderRadius: s(10),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: surface.border,
        backgroundColor: surface.surface,
        paddingHorizontal: s(12),
        paddingVertical: s(9),
        overflow: 'hidden',
      }}
    >
      {collapsible ? (
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={{ flexDirection: 'row', alignItems: 'center', marginBottom: expanded ? s(5) : 0 }}
        >
          {header}
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: s(5) }}>
          {header}
        </View>
      )}
      {expanded ? <View>{children}</View> : null}
    </View>
  )
})
