import { memo } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export type ManageTab = 'download' | 'upload' | 'failed' | 'done'

const TAB_OPTIONS: Array<{ id: ManageTab; label: string }> = [
  { id: 'download', label: '下载' },
  { id: 'upload', label: '上传' },
  { id: 'failed', label: '异常' },
  { id: 'done', label: '完成' },
]

export default memo(
  ({ tab, onTabChange }: { tab: ManageTab; onTabChange: (tab: ManageTab) => void }) => {
    const theme = useTheme()
    const surface = useSurface()
    return (
      <View style={styles.row}>
        <View
          style={[
            styles.shell,
            {
              backgroundColor: surface.surface,
              borderColor: surface.border,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.pillScroll}
            contentContainerStyle={styles.pillRow}
          >
            {TAB_OPTIONS.map((option) => {
              const selected = option.id === tab
              return (
                <TouchableOpacity
                  key={option.id}
                  activeOpacity={0.75}
                  onPress={() => {
                    onTabChange(option.id)
                  }}
                  style={[
                    styles.pill,
                    { backgroundColor: selected ? surface.elevated : 'transparent' },
                  ]}
                >
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  shell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
    overflow: 'hidden',
  },
  pillScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pill: {
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
})
