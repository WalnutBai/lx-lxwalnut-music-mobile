import { memo, useEffect, useMemo, useRef } from 'react'
import { Animated, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

export interface SelectionAction {
  key: string
  label: string
  onPress: () => void
  hidden?: boolean
}

export interface SelectionBarProps {
  visible: boolean
  allSelected: boolean
  rangeEnabled: boolean
  onRange: () => void
  onInvert: () => void
  onToggleAll: () => void
  floatingActions?: SelectionAction[]
}

export const SELECTION_BAR_HEIGHT = scaleSizeH(144)

export const SelectionChip = ({
  text,
  enabled = true,
  onPress,
}: {
  text: string
  enabled?: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      disabled={!enabled}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: theme['c-primary'], opacity: enabled ? 1 : 0.45 },
      ]}
    >
      <Text size={14} color={theme['c-on-primary']} style={styles.chipText}>
        {text}
      </Text>
    </TouchableOpacity>
  )
}

export default memo(
  ({
    visible,
    allSelected,
    rangeEnabled,
    onRange,
    onInvert,
    onToggleAll,
    floatingActions,
  }: SelectionBarProps) => {
    const t = useI18n()
    const bottomSafePadding = useBottomPlayerSafePadding()
    const animFade = useRef(new Animated.Value(0)).current
    const animTranslateY = useRef(new Animated.Value(12)).current
    const visibleRef = useRef(false)

    useEffect(() => {
      if (visible && !visibleRef.current) {
        visibleRef.current = true
        animTranslateY.setValue(12)
        Animated.parallel([
          Animated.timing(animFade, { toValue: 1, duration: 180, useNativeDriver: true }),
          Animated.timing(animTranslateY, { toValue: 0, duration: 180, useNativeDriver: true }),
        ]).start()
      } else if (!visible && visibleRef.current) {
        visibleRef.current = false
        Animated.parallel([
          Animated.timing(animFade, { toValue: 0, duration: 160, useNativeDriver: true }),
          Animated.timing(animTranslateY, { toValue: 12, duration: 160, useNativeDriver: true }),
        ]).start()
      }
    }, [visible, animFade, animTranslateY])

    const visibleActions = useMemo(
      () => (floatingActions ?? []).filter((action) => !action.hidden),
      [floatingActions]
    )

    if (!visible && !visibleRef.current) return null

    const bottomPos = Math.max(bottomSafePadding, 12)

    return (
      <Animated.View
        style={[
          styles.wrap,
          {
            bottom: bottomPos,
            opacity: animFade,
            transform: [{ translateY: animTranslateY }],
          },
        ]}
        pointerEvents={visible ? 'box-none' : 'none'}
      >
        {visibleActions.length ? (
          <View style={styles.actionsRow} pointerEvents="box-none">
            {visibleActions.map((action) => (
              <SelectionChip
                key={action.key}
                text={action.label}
                onPress={action.onPress}
              />
            ))}
          </View>
        ) : null}
        <View style={styles.chips} pointerEvents="box-none">
          <SelectionChip
            text={t('list_select_range')}
            enabled={rangeEnabled}
            onPress={onRange}
          />
          <SelectionChip text={t('list_select_unall')} onPress={onInvert} />
          <SelectionChip
            text={t(allSelected ? 'list_unselect_all' : 'list_select_all')}
            onPress={onToggleAll}
          />
        </View>
      </Animated.View>
    )
  }
)

const styles = createStyle({
  wrap: {
    position: 'absolute',
    left: 8,
    right: 8,
    zIndex: 51,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  chips: {
    alignItems: 'flex-end',
  },
  chip: {
    marginBottom: 10,
    marginLeft: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    elevation: 8,
    shadowColor: 'rgba(0, 0, 0, 0.28)',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  chipText: {
    fontWeight: 'bold',
    includeFontPadding: false,
  },
})
