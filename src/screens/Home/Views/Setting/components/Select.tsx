import { forwardRef, memo, useImperativeHandle, useMemo, useRef, useState } from 'react'

import { Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import Button, { type BtnType } from '@/components/common/Button'
import Modal, { type ModalType } from '@/components/common/Modal'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useAk } from '../prts/useAk'

export interface SelectOption {
  id: string
  label: string
}

interface SelectProps {
  options: readonly SelectOption[]
  activeId: string
  onSelect: (id: string) => void
  disabled?: boolean
  minWidth?: number
}

export interface SelectType {
  show: () => void
}

interface Frame {
  x: number
  y: number
  w: number
  h: number
}

const Select = forwardRef<SelectType, SelectProps>((props, ref) => {
  const { options, activeId, onSelect, disabled = false, minWidth = 170 } = props
  const theme = useTheme()
  const { ak } = useAk()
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

  const current = useMemo(() => options.find((o) => o.id === activeId), [options, activeId])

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
  const cardHeight = Math.min(options.length, 8) * rowHeight + s(12)
  const spaceBelow = windowSize.height - (frame.y + frame.h)
  const showBelow = spaceBelow >= cardHeight + s(8)
  const maxLeft = Math.max(windowSize.width - cardWidth - s(8), s(8))
  const cardLeft = Math.min(Math.max(frame.x + frame.w - cardWidth, s(8)), maxLeft)
  const cardTop = showBelow ? frame.y + frame.h + s(4) : Math.max(frame.y - cardHeight - s(4), s(8))

  return (
    <>
      <Button ref={btnRef} onPress={show} disabled={disabled}>
        <View style={styles.trigger}>
          <Text size={14} color={theme['c-font-label']} numberOfLines={1}>
            {current?.label ?? ''}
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
              borderColor: ak.border,
            },
          ]}
          onStartShouldSetResponder={() => true}
        >
          <ScrollView keyboardShouldPersistTaps="always">
            {options.map((option) => {
              const active = option.id === activeId
              return (
                <TouchableOpacity
                  key={option.id}
                  activeOpacity={0.6}
                  style={[styles.item, { height: rowHeight, paddingHorizontal: s(16) }]}
                  onPress={() => {
                    hide()
                    if (!active) onSelect(option.id)
                  }}
                >
                  <Text
                    style={styles.itemText}
                    size={15}
                    color={active ? theme['c-primary'] : theme['c-font']}
                    numberOfLines={1}
                  >
                    {option.label}
                  </Text>
                  {active ? (
                    <SvgIcon name="check" rawSize={s(18)} color={theme['c-primary']} />
                  ) : null}
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </Animated.View>
      </Modal>
    </>
  )
})

export default memo(Select)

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
    marginLeft: 3,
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
})
