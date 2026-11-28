import { forwardRef, useImperativeHandle, useRef } from 'react'
import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { styles } from './styles'

export interface FaqModalHandle {
  setVisible: (visible: boolean) => void
}

const FaqModal = forwardRef<FaqModalHandle>((_props, ref) => {
  const t = useI18n()
  const modalRef = useRef<LogConfirmAlertType>(null)

  useImperativeHandle(ref, () => ({
    setVisible: (visible: boolean) => modalRef.current?.setVisible(visible),
  }))

  return (
    <LogConfirmAlert
      ref={modalRef}
      cancelText={t('setting_basic_source_test_close')}
      showConfirm={false}
    >
      <View style={styles.logContent} onStartShouldSetResponder={() => true}>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 12 }}>
          {t('setting_basic_source_test_faq_intro')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, fontWeight: '600', marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_title')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 12 }}>
          {t('setting_basic_source_test_faq_q1')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, fontWeight: '600', marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_reasons_title')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_reason1')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_reason2')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_reason3')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          {t('setting_basic_source_test_faq_reason4')}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginTop: 12, fontWeight: '600' }}>
          {t('setting_basic_source_test_faq_solution')}
        </Text>
      </View>
    </LogConfirmAlert>
  )
})

FaqModal.displayName = 'FaqModal'

export default FaqModal
