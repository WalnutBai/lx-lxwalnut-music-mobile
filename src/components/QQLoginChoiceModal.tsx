import { forwardRef, useImperativeHandle, useRef } from 'react'
import { useI18n } from '@/lang'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'

export interface QQLoginChoiceModalType {
  show: () => void
}
export default forwardRef<QQLoginChoiceModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const t = useI18n()
  useImperativeHandle(ref, () => ({ show: () => modalRef.current?.setVisible(true) }), [])
  const choose = (event: 'showTxPhoneLogin' | 'showTxWebLogin') => {
    modalRef.current?.setVisible(false)
    global.app_event.emit(event)
  }
  return (
    <Modal ref={modalRef}>
      {}
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
            borderColor: theme['c-surface-border'],
          },
        ]}
      >
        <Text size={18} weight="600">
          {t('choose_qq_login')}
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => choose('showTxPhoneLogin')}>
          <Text>{t('login_phone_method')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => choose('showTxWebLogin')}>
          <Text>{t('login_web_method')}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => modalRef.current?.setVisible(false)}>
          <Text color={theme['c-font-label']}>{t('cancel')}</Text>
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
