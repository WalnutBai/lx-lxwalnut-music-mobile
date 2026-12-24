import { useImperativeHandle, forwardRef, useMemo, useRef } from 'react'
import { StyleSheet, View, TouchableOpacity } from 'react-native'

import Modal, { type ModalType } from './Modal'
import { Icon } from '@/components/common/Icon'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useTheme } from '@/store/theme/hook'
import Text from './Text'

interface DialogProps {
  onHide?: () => void
  onRequestHide?: () => void
  keyHide?: boolean
  bgHide?: boolean
  closeBtn?: boolean
  title?: string
  children: React.ReactNode | React.ReactNode[]
  height?: number | `${number}%`
  width?: `${number}%`
}

export interface DialogType {
  setVisible: (visible: boolean) => void
}

export default forwardRef<DialogType, DialogProps>(
  (
    {
      onHide,
      onRequestHide,
      keyHide = true,
      bgHide = true,
      closeBtn = true,
      title = '',
      children,
      height,
      width,
    }: DialogProps,
    ref
  ) => {
    const theme = useTheme()
    const { keyboardShown, keyboardHeight } = useKeyboard()
    const { width: windowWidth } = useWindowSize()
    const k = getPageScaleSoft(windowWidth)
    const s = (v: number) => Math.round(v * k)
    const modalRef = useRef<ModalType>(null)

    useImperativeHandle(ref, () => ({
      setVisible(visible: boolean) {
        modalRef.current?.setVisible(visible)
      },
    }))

    const closeBtnComponent = useMemo(() => {
      return closeBtn ? (
        <TouchableOpacity
          style={[styles.closeBtn, { width: s(32), height: s(32), borderRadius: s(16) }]}
          activeOpacity={0.6}
          onPress={onRequestHide ?? (() => modalRef.current?.setVisible(false))}
        >
          <Icon name="close" color={theme['c-font-label']} size={14} />
        </TouchableOpacity>
      ) : null
    }, [closeBtn, theme, k, onRequestHide])

    return (
      <Modal
        onHide={onHide}
        onRequestHide={onRequestHide}
        keyHide={keyHide}
        bgHide={bgHide}
        bgColor="rgba(0,0,0,.5)"
        ref={modalRef}
      >
        <View pointerEvents={onRequestHide ? 'box-none' : undefined} style={{ ...styles.centeredView, paddingBottom: keyboardShown ? keyboardHeight : 0 }}>
          <View
            style={{
              ...styles.modalView,
              maxWidth: Math.min(windowWidth * 0.9, s(420)),
              minWidth: Math.min(windowWidth * 0.62, s(320)),
              ...(width ? { width, maxWidth: width, minWidth: width } : null),
              borderRadius: s(16),
              borderColor: theme['c-surface-border'],
              height,
              backgroundColor: theme['c-popup-background'],
            }}
          >
            <View
              style={{
                ...styles.header,
                paddingLeft: s(16),
                paddingRight: closeBtn ? s(6) : s(16),
                paddingTop: s(4),
                minHeight: s(44),
              }}
            >
              <Text style={styles.title} size={16} color={theme['c-font']} numberOfLines={1}>
                {title}
              </Text>
              {closeBtnComponent}
            </View>
            {children}
          </View>
        </View>
      </Modal>
    )
  }
)

const styles = createStyle({
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalView: {
    maxWidth: '90%',
    minWidth: '62%',
    maxHeight: '78%',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    flex: 1,
    fontWeight: '600',
    marginRight: 8,
  },
  closeBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
