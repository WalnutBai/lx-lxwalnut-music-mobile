import { memo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

interface CardProps {
  title: string
  desc?: string
  right?: ReactNode
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

export default memo(({ title, desc, right, children, style }: CardProps) => {
  const theme = useTheme()
  return (
    <View style={[styles.card, style, { backgroundColor: theme['c-content-background'] }]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={{ ...styles.bar, backgroundColor: theme['c-primary'] }} />
          <Text size={15} style={styles.title}>
            {title}
          </Text>
        </View>
        {right ?? null}
      </View>
      {desc ? (
        <Text size={12} color={theme['c-font-label']} style={styles.desc}>
          {desc}
        </Text>
      ) : null}
      {children}
    </View>
  )
})

/** 无数据占位 */
export const EmptyTip = memo(({ text }: { text: string }) => {
  const theme = useTheme()
  return (
    <View style={styles.empty}>
      <Text size={13} color={theme['c-font-label']}>
        {text}
      </Text>
    </View>
  )
})

const styles = createStyle({
  card: {
    marginHorizontal: 12,
    marginTop: 12,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  bar: {
    width: 3,
    height: 14,
    borderRadius: 2,
    marginRight: 7,
  },
  title: {
    fontWeight: '600',
  },
  desc: {
    marginTop: 4,
    marginLeft: 10,
  },
  empty: {
    paddingVertical: 22,
    alignItems: 'center',
  },
})
