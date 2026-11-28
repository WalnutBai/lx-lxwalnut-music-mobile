import { memo, type ReactNode } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Input from '@/components/common/Input'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'

export interface ListHeaderBottomAreaProps {
  isLandscape?: boolean
  showSearchBar?: boolean
  searchText?: string
  onSearchTextChanged?: (text: string) => void
  searchPlaceholder?: string
  isFuzzySearch?: boolean
  onToggleSearchMode?: () => void
  panel?: ReactNode
}

export default memo(
  ({
    isLandscape = false,
    showSearchBar = false,
    searchText = '',
    onSearchTextChanged,
    searchPlaceholder: searchPlaceholderProp,
    isFuzzySearch = true,
    onToggleSearchMode,
    panel,
  }: ListHeaderBottomAreaProps) => {
    const theme = useTheme()
    const t = useI18n()
    const searchPlaceholder = searchPlaceholderProp ?? t('list_search_placeholder')

    return (
      <View style={[styles.bottomArea, isLandscape && styles.bottomAreaLandscape]}>
        {showSearchBar ? (
          <View style={styles.searchBarContainer}>
            <Input
              placeholder={searchPlaceholder}
              value={searchText}
              onChangeText={onSearchTextChanged}
              autoFocus
              style={{
                ...styles.searchInput,
                backgroundColor: theme['c-primary-input-background'],
              }}
            />
            <TouchableOpacity style={styles.searchModeButton} onPress={onToggleSearchMode}>
              {isFuzzySearch ? (
                <Icon name="search-2" size={20} color={theme['c-font-label']} />
              ) : (
                <SvgIcon name="fuzzy-search" size={24} color={theme['c-font-label']} />
              )}
            </TouchableOpacity>
          </View>
        ) : null}
        {panel}
      </View>
    )
  }
)

const styles = createStyle({
  bottomArea: {
    marginTop: 10,
  },
  bottomAreaLandscape: {
    marginTop: 8,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 5,
    paddingLeft: 10,
  },
  searchInput: {
    flex: 1,
    height: 32,
    borderWidth: 0,
    borderRadius: 4,
    paddingHorizontal: 10,
    fontSize: 14,
    justifyContent: 'center',
  },
  searchModeButton: {
    width: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
