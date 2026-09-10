import { forwardRef, useImperativeHandle, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { log } from '@/utils/log'

export interface QQLoginChoiceModalType {
  show: () => void
}
export default forwardRef<QQLoginChoiceModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  useImperativeHandle(ref, () => ({ show: () => modalRef.current?.setVisible(true) }), [])
  const choose = (event: 'showTxPhoneLogin' | 'showTxWebLogin') => {
    log.info('[登录][QQ]选择登录方式', { event })
    modalRef.current?.setVisible(false)
    global.app_event.emit(event)
  }
  return (
    <Modal ref={modalRef}>
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <Text size={18} weight="600">
          选择QQ音乐登录方式
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => choose('showTxPhoneLogin')}>
          <Text>手机号登录</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => choose('showTxWebLogin')}>
          <Text>网页登录</Text>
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
    borderColor: '#999',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
