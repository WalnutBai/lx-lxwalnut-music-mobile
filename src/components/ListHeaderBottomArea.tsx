import { memo, useEffect, useRef, type ReactNode } from 'react'
import { View, Animated, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Button from '@/components/common/Button'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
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
  isMultiSelectMode?: boolean
  selectMode?: 'single' | 'range'
  onSwitchSelectMode?: (mode: 'single' | 'range') => void
  isSelectAll?: boolean
  onSelectAll?: (isAll: boolean) => void
  onExitSelectMode?: () => void
  onBatchDownload?: () => void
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
    isMultiSelectMode = false,
    selectMode = 'single',
    onSwitchSelectMode,
    isSelectAll = false,
    onSelectAll,
    onExitSelectMode,
    onBatchDownload,
    panel,
  }: ListHeaderBottomAreaProps) => {
    const theme = useTheme()
    const t = useI18n()
    const searchPlaceholder = searchPlaceholderProp ?? t('list_search_placeholder')
    const animFade = useRef(new Animated.Value(1)).current
    const prevIsMultiSelect = useRef(isMultiSelectMode)

    useEffect(() => {
      if (prevIsMultiSelect.current !== isMultiSelectMode) {
        if (isMultiSelectMode) {
          animFade.setValue(0)
          Animated.timing(animFade, { toValue: 1, duration: 200, useNativeDriver: true }).start()
        }
        prevIsMultiSelect.current = isMultiSelectMode
      }
    }, [isMultiSelectMode, animFade])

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
        {isMultiSelectMode ? (
          <Animated.View style={[styles.multiSelectBar, { opacity: animFade }]}>
            <View style={styles.multiSelectBtnGroup}>
              <Button
                onPress={() => onSwitchSelectMode?.('single')}
                style={{
                  ...styles.multiSelectBtn,
                  backgroundColor:
                    selectMode === 'single' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
                }}
              >
                <Text size={13} color={theme['c-button-font']}>
                  {t('list_select_single')}
                </Text>
              </Button>
              <Button
                onPress={() => onSwitchSelectMode?.('range')}
                style={{
                  ...styles.multiSelectBtn,
                  backgroundColor:
                    selectMode === 'range' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
                }}
              >
                <Text size={13} color={theme['c-button-font']}>
                  {t('list_select_range')}
                </Text>
              </Button>
            </View>
            <TouchableOpacity onPress={onBatchDownload} style={styles.multiSelectBtn}>
              <Text size={13} color={theme['c-button-font']}>
                {t('download')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onSelectAll?.(!isSelectAll)}
              style={styles.multiSelectBtn}
            >
              <Text size={13} color={theme['c-button-font']}>
                {t(isSelectAll ? 'list_select_unall' : 'list_select_all')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onExitSelectMode} style={styles.multiSelectBtn}>
              <Text size={13} color={theme['c-button-font']}>
                {t('list_select_cancel')}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        ) : (
          panel
        )}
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
  multiSelectBar: {
    flexDirection: 'row',
    width: '100%',
    flexGrow: 0,
    flexShrink: 0,
  },
  multiSelectBtnGroup: {
    flexDirection: 'row',
    flex: 1,
  },
  multiSelectBtn: {
    paddingLeft: 18,
    paddingRight: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 12,
    paddingBottom: 12,
  },
})
