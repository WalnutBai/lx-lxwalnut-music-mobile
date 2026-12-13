import { forwardRef, memo, useImperativeHandle, useRef, useState } from 'react'

import { Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import Button, { type BtnType } from '@/components/common/Button'
import Modal, { type ModalType } from '@/components/common/Modal'
import { Icon } from '@/components/common/Icon'
import Checkbox from '@/components/common/CheckBox/Checkbox'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export interface MultiSelectOption {
  id: string
  label: string
  checked: boolean
}

interface MultiSelectProps {
  options: readonly MultiSelectOption[]
  onToggle: (id: string) => void
  summary: string
  disabled?: boolean
  minWidth?: number
}

export interface MultiSelectType {
  show: () => void
}

interface Frame {
  x: number
  y: number
  w: number
  h: number
}

const MultiSelect = forwardRef<MultiSelectType, MultiSelectProps>((props, ref) => {
  const { options, onToggle, summary, disabled = false, minWidth = 170 } = props
  const t = useI18n()
  const theme = useTheme()
  const windowSize = useWindowSize()
  const k = getPageScaleSoft(windowSize.width)
  const s = (v: number) => Math.round(v * k)

  const btnRef = useRef<BtnType>(null)
  const modalRef = useRef<ModalType>(null)
  const [frame, setFrame] = useState<Frame>({ x: 0, y: 0, w: 0, h: 0 })

  const enter = useSharedValue(0)
  const cardAnim = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 8 }],
  }))

  const hide = () => modalRef.current?.setVisible(false)

  const show = () => {
    if (disabled) return
    btnRef.current?.measure((fx, fy, w, h, px, py) => {
      setFrame({ x: Math.ceil(px), y: Math.ceil(py), w: Math.ceil(w), h: Math.ceil(h) })
      enter.value = 0
    requestAnimationFrame(() => modalRef.current?.setVisible(true))
    enter.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) })
    })
  }

  useImperativeHandle(ref, () => ({ show }))

  const rowHeight = s(46)
  const cardWidth = Math.max(frame.w, s(minWidth))
  const rowCount = options.length + 1
  const cardHeight = Math.min(rowCount, 8) * rowHeight + s(12)
  const spaceBelow = windowSize.height - (frame.y + frame.h)
  const showBelow = spaceBelow >= cardHeight + s(8)
  const maxLeft = Math.max(windowSize.width - cardWidth - s(8), s(8))
  const cardLeft = Math.min(Math.max(frame.x + frame.w - cardWidth, s(8)), maxLeft)
  const cardTop = showBelow ? frame.y + frame.h + s(4) : Math.max(frame.y - cardHeight - s(4), s(8))

  const tintColors = { true: theme['c-primary'], false: theme['c-600'] }

  return (
    <>
      <Button ref={btnRef} onPress={show} disabled={disabled}>
        <View style={styles.trigger}>
          <Text size={14} color={theme['c-font-label']} numberOfLines={1}>
            {summary}
          </Text>
          <View style={styles.arrow}>
            <View style={styles.arrowUp}>
              <Icon name="chevron-right" size={9} color={theme['c-font-label']} />
            </View>
            <View style={styles.arrowDown}>
              <Icon name="chevron-right" size={9} color={theme['c-font-label']} />
            </View>
          </View>
        </View>
      </Button>
      <Modal ref={modalRef}>
        <Pressable style={StyleSheet.absoluteFill} onPress={hide} />
        <Animated.View
          style={[
            cardAnim,
            styles.card,
            {
              left: cardLeft,
              top: cardTop,
              width: cardWidth,
              maxHeight: Math.floor(windowSize.height * 0.6),
              backgroundColor: theme['c-popup-background'],
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme['c-border-background'],
            },
          ]}
          onStartShouldSetResponder={() => true}
        >
          <ScrollView keyboardShouldPersistTaps="always">
            {options.map((option) => (
              <TouchableOpacity
                key={option.id}
                activeOpacity={0.6}
                style={[styles.item, { height: rowHeight, paddingHorizontal: s(16) }]}
                onPress={() => {
                  onToggle(option.id)
                }}
              >
                <Text
                  style={styles.itemText}
                  size={15}
                  color={option.checked ? theme['c-primary'] : theme['c-font']}
                  numberOfLines={1}
                >
                  {option.label}
                </Text>
                <View pointerEvents="none">
                  <Checkbox
                    status={option.checked ? 'checked' : 'unchecked'}
                    tintColors={tintColors}
                  />
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity
            activeOpacity={0.6}
            style={[
              styles.item,
              styles.closeRow,
              {
                height: rowHeight,
                paddingHorizontal: s(16),
                borderTopColor: theme['c-border-background'],
              },
            ]}
            onPress={hide}
          >
            <Text style={styles.itemText} size={15} color={theme['c-font']}>
              {t('close')}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </Modal>
    </>
  )
})

export default memo(MultiSelect)

const styles = createStyle({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
    maxWidth: 220,
  },
  arrow: {
    marginLeft: 6,
    justifyContent: 'center',
  },
  arrowUp: {
    transform: [{ rotate: '-90deg' }],
  },
  arrowDown: {
    transform: [{ rotate: '90deg' }],
    marginTop: -2,
  },

  card: {
    position: 'absolute',
    borderRadius: 8,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemText: {
    flex: 1,
    marginRight: 10,
  },
  closeRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
