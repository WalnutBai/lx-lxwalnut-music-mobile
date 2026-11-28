import { memo } from 'react'
import { View } from 'react-native'
import DetailSearchBar from '@/components/DetailSearchBar'
import DetailBackButton from '@/components/DetailBackButton'
import { createStyle } from '@/utils/tools'

export const DETAIL_TOP_BAR_HEIGHT = 42

export interface DetailTopBarSearch {
  placeholder: string
  value: string
  onChangeText: (text: string) => void
  right?: React.ReactNode
}

export interface DetailTopBarProps {
  statusBarHeight: number
  onBack?: () => void
  search?: DetailTopBarSearch
  backPlaceholder?: boolean
}

export default memo(
  ({ statusBarHeight, onBack, search, backPlaceholder = false }: DetailTopBarProps) => {
    return (
      <View style={[styles.wrap, { paddingTop: statusBarHeight }]} pointerEvents="box-none">
        <View style={styles.row} pointerEvents="box-none">
          {onBack ? (
            <View style={styles.backSlot}>
              <DetailBackButton onPress={onBack} />
            </View>
          ) : backPlaceholder ? (
            <View style={styles.backPlaceholder} />
          ) : null}
          {search ? (
            <View style={styles.searchWrap}>
              <DetailSearchBar
                placeholder={search.placeholder}
                value={search.value}
                onChangeText={search.onChangeText}
              />
              {search.right}
            </View>
          ) : null}
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  wrap: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
  },
  backSlot: {
    marginRight: 8,
  },
  backPlaceholder: {
    width: 34,
    height: 34,
    marginRight: 8,
  },
  searchWrap: {
    flex: 1,
    height: 34,
  },
})
