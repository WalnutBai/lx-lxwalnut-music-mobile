import { memo, useCallback, useMemo, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { getLayoutScale } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { LIB } from '@/theme/sectionMetrics'
import useBottomInset from '@/hooks/useBottomInset'
const DRAWER_OVERLAY_CLEARANCE = 150

export interface LibraryPlatformItem {
  id: string
  label: string
  icon?: string
}

export interface LibrarySectionItem {
  id: string
  label: string
  icon?: string
}

export interface LibraryDrawerProps {
  width: number
  platforms: LibraryPlatformItem[]
  currentPlatform: string
  onSelectPlatform: (id: string) => void
  sections: LibrarySectionItem[]
  currentSection: string
  onSelectSection: (id: string) => void
  onOpenSearch: () => void
  showSearchEntry?: boolean
  footerEntries?: { id: string; label: string; onPress: () => void }[]
}

const PLATFORM_ICONS: Record<string, string> = {
  local: 'home',
  webdav: 'sd-card',
  onedrive: 'download-2',
  xiaoai: 'volume-higt',
}
const DEFAULT_PLATFORM_ICON = 'music_time'
const DEFAULT_SECTION_ICON = 'music_time'

export default memo(function LibraryDrawer({
  width,
  platforms,
  currentPlatform,
  onSelectPlatform,
  sections,
  currentSection,
  onSelectSection,
  onOpenSearch,
  showSearchEntry = true,
  footerEntries,
}: LibraryDrawerProps) {
  const theme = useTheme()
  const t = useI18n()
  const bottomInset = useBottomInset()
  const bottomClearance = bottomInset + DRAWER_OVERLAY_CLEARANCE
  const [platformExpanded, setPlatformExpanded] = useState(false)

  const currentPlatformIndex = useMemo(() => {
    const index = platforms.findIndex((item) => item.id === currentPlatform)
    return index < 0 ? 0 : index
  }, [platforms, currentPlatform])

  const visiblePlatforms = useMemo(
    () =>
      platformExpanded
        ? platforms
        : platforms.slice(currentPlatformIndex, currentPlatformIndex + 1),
    [platformExpanded, platforms, currentPlatformIndex]
  )

  const handlePlatformPress = useCallback(
    (id: string) => {
      if (platformExpanded) {
        onSelectPlatform(id)
        setPlatformExpanded(false)
      } else {
        setPlatformExpanded(true)
      }
    },
    [platformExpanded, onSelectPlatform]
  )

  const cardMaxHeight = useMemo(
    () => getLayoutScale(LIB.rowHeight + LIB.rowMarginV * 2) * LIB.maxVisibleRows,
    []
  )

  return (
    <View style={[styles.container, { width, backgroundColor: theme['c-content-background'] }]}>
      {showSearchEntry ? (
        <TouchableOpacity
          style={[styles.searchRow, { backgroundColor: theme['c-primary-background'] }]}
          activeOpacity={0.75}
          onPress={onOpenSearch}
        >
          <Icon name="search-2" size={LIB.searchIcon} color={theme['c-primary']} />
          <Text
            size={LIB.searchFont}
            color={theme['c-font']}
            style={styles.searchLabel}
            numberOfLines={1}
          >
            {t('list_search_placeholder')}
          </Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.gap10} />

      <View style={[styles.card, { backgroundColor: theme['c-primary-background'] }]}>
        {visiblePlatforms.map((platform) => {
          const selected = platform.id === currentPlatform
          return (
            <TouchableOpacity
              key={platform.id}
              style={styles.rowWrap}
              activeOpacity={0.75}
              onPress={() => handlePlatformPress(platform.id)}
            >
              <View
                style={[
                  styles.row,
                  selected ? { backgroundColor: theme['c-primary-background-hover'] } : null,
                ]}
              >
                <Icon
                  name={platform.icon ?? PLATFORM_ICONS[platform.id] ?? DEFAULT_PLATFORM_ICON}
                  size={LIB.rowIcon}
                  color={theme['c-primary']}
                />
                <Text
                  size={LIB.rowFont}
                  color={theme['c-font']}
                  style={[styles.rowLabel, selected ? styles.rowLabelActive : null]}
                  numberOfLines={1}
                >
                  {platform.label}
                </Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      <View style={styles.gap12} />

      {sections.length > 0 || footerEntries?.length ? (
        <ScrollView style={styles.outerScroller} showsVerticalScrollIndicator={false}>
          <View style={[styles.card, { backgroundColor: theme['c-primary-background'] }]}>
            <ScrollView
              style={[styles.innerScroller, { maxHeight: cardMaxHeight }]}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {sections.map((section) => {
                const selected = section.id === currentSection
                return (
                  <TouchableOpacity
                    key={section.id}
                    style={styles.rowWrap}
                    activeOpacity={0.75}
                    onPress={() => onSelectSection(section.id)}
                  >
                    <View
                      style={[
                        styles.row,
                        selected ? { backgroundColor: theme['c-primary-background-hover'] } : null,
                      ]}
                    >
                      <Icon
                        name={section.icon ?? DEFAULT_SECTION_ICON}
                        size={LIB.rowIcon}
                        color={selected ? theme['c-primary'] : theme['c-font-label']}
                      />
                      <Text
                        size={LIB.rowFont}
                        color={theme['c-font']}
                        style={[styles.rowLabel, selected ? styles.rowLabelActive : null]}
                        numberOfLines={1}
                      >
                        {section.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )
              })}
              {footerEntries?.map((entry) => (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.rowWrap}
                  activeOpacity={0.75}
                  onPress={entry.onPress}
                >
                  <View style={styles.row}>
                    <Icon name="setting" size={LIB.rowIcon} color={theme['c-font-label']} />
                    <Text
                      size={LIB.rowFont}
                      color={theme['c-font']}
                      style={styles.rowLabel}
                      numberOfLines={1}
                    >
                      {entry.label}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          <View style={{ height: bottomClearance }} />
        </ScrollView>
      ) : (
        <View style={{ height: bottomClearance }} />
      )}
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: LIB.rowMarginH,
    paddingHorizontal: LIB.searchRowPaddingH,
    paddingVertical: LIB.searchRowPaddingV,
    borderRadius: LIB.searchRowRadius,
  },
  searchLabel: {
    flex: 1,
    marginLeft: 12,
  },
  gap10: {
    height: 10,
  },
  gap12: {
    height: 12,
  },
  outerScroller: {
    flex: 1,
  },
  innerScroller: {
    flexGrow: 0,
  },
  card: {
    marginHorizontal: LIB.rowMarginH,
    paddingVertical: LIB.cardPaddingV,
    borderRadius: LIB.cardRadius,
  },
  rowWrap: {
    marginHorizontal: 6,
    marginVertical: LIB.rowMarginV,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: LIB.rowHeight,
    paddingHorizontal: LIB.rowPaddingH,
    borderRadius: LIB.rowRadius,
  },
  rowLabel: {
    flex: 1,
    marginLeft: 12,
  },
  rowLabelActive: {
    fontWeight: '700',
  },
})
