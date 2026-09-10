import { forwardRef, useImperativeHandle, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { log } from '@/utils/log'

export interface WyLoginChoiceModalType {
  show: () => void
}

export default forwardRef<WyLoginChoiceModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  useImperativeHandle(ref, () => ({ show: () => modalRef.current?.setVisible(true) }), [])
  const choose = (event: 'showWyPhoneLogin' | 'showWebLogin') => {
    log.info('[登录][网易]选择登录方式', { event })
    modalRef.current?.setVisible(false)
    global.app_event.emit(event)
  }
  return (
    <Modal ref={modalRef} bgHide={true}>
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <Text size={18} weight="600">
          选择网易云登录方式
        </Text>
        <TouchableOpacity
          style={[styles.button, { borderColor: theme['c-border-background'] }]}
          onPress={() => choose('showWyPhoneLogin')}
        >
          <Text>手机号登录</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, { borderColor: theme['c-border-background'] }]}
          onPress={() => choose('showWebLogin')}
        >
          <Text>扫码登录（网页登录）</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => modalRef.current?.setVisible(false)}>
          <Text color={theme['c-font-label']}>取消</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '35%',
    padding: 20,
    borderRadius: 12,
    gap: 12,
  },
  button: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
