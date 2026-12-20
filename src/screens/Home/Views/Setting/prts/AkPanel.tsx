import { memo, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'
import { useSurface } from '@/store/theme/hook'
import { AK_SHAPE } from './tokens'

interface Props {
  title: string
  titleEn?: string
  index?: string
  count?: number | string
  right?: ReactNode
  children: ReactNode | ReactNode[]
  collapsible?: boolean
  defaultExpanded?: boolean
  sectionId?: string
}

const HEAD_H = AK_SHAPE.headerH
const FOLD = AK_SHAPE.foldSize

const AkPanel = ({
  title,
  index,
  count,
  right,
  children,
  collapsible = false,
  defaultExpanded = true,
}: Props) => {
  const { ak, s } = useAk()
  const surface = useSurface()
  const [expanded, setExpanded] = useState(collapsible ? defaultExpanded : true)
  const open = collapsible ? expanded : true

  const toggle = () => {
    if (!collapsible) return
    setExpanded((prev) => !prev)
  }

  const header = (
    <>
      {index ? (
        <Text
          size={11}
          color={ak.fgSubtle}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(11) * 0.12,
          }}
        >
          {index}
        </Text>
      ) : null}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
        <Text
          size={17}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '800', letterSpacing: s(17) * 0.01 }}
        >
          {title}
        </Text>
      </View>
      {right ? <View>{right}</View> : null}
      {count != null ? (
        <Text
          size={10}
          color={ak.fgSubtle}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(10) * 0.08,
          }}
        >
          {typeof count === 'number' ? String(count).padStart(2, '0') : count}
        </Text>
      ) : null}
      {collapsible ? (
        <View
          style={{
            width: s(FOLD),
            height: s(FOLD),
            borderRadius: s(FOLD) / 2,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: open ? ak.accent : ak.border,
            backgroundColor: open ? ak.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              position: 'absolute',
              width: s(9),
              height: s(1.5),
              backgroundColor: open ? ak.accentFg : ak.fgMuted,
            }}
          />
          {open ? null : (
            <View
              style={{
                position: 'absolute',
                width: s(1.5),
                height: s(9),
                backgroundColor: ak.fgMuted,
              }}
            />
          )}
        </View>
      ) : null}
    </>
  )

  const headerStyle = {
    height: s(HEAD_H),
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingLeft: s(14),
    paddingRight: s(14),
    gap: s(12),
  }

  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: surface.border,
        borderRadius: s(AK_SHAPE.radiusCard),
        backgroundColor: surface.surface,
        overflow: 'hidden',
      }}
    >
      {collapsible ? (
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: open }}
          style={headerStyle}
        >
          {header}
        </Pressable>
      ) : (
        <View style={headerStyle}>{header}</View>
      )}
      {open ? <View>{children}</View> : null}
    </View>
  )
}

export default memo(AkPanel)
export { AkPanel }
