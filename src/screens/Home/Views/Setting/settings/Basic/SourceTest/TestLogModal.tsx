import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Clipboard, View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { clearSourceTestLogs, getSourceTestLogs } from '@/utils/log'
import { toast } from '@/utils/tools'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { styles } from './styles'

export interface TestLogModalHandle {
  setVisible: (visible: boolean) => void
}

const TestLogModal = forwardRef<TestLogModalHandle>((_props, ref) => {
  const t = useI18n()
  const [logText, setLogText] = useState('')
  const modalRef = useRef<LogConfirmAlertType>(null)

  const getSourceTestLog = async () => {
    try {
      const log = await getSourceTestLogs()
      const logArr = log.split(
        /^----lx source test log----\n|\n----lx source test log----\n|\n----lx source test log----$/
      )
      logArr.reverse()
      const formattedLog = logArr
        .filter((line) => line.trim())
        .join('\n\n')
        .replace(/^\n+|\n+$/, '')
      setLogText(formattedLog)
    } catch {
      setLogText('')
    }
  }

  const copyToClipboard = async () => {
    try {
      await Clipboard.setString(logText)
      toast(t('setting_basic_source_test_copy_success'))
    } catch {
      toast(t('setting_basic_source_test_copy_failed'))
    }
  }

  const handleCleanLog = () => {
    void clearSourceTestLogs().then(() => {
      toast(t('setting_basic_source_test_logs_cleared'))
      getSourceTestLog()
    })
  }

  useImperativeHandle(ref, () => ({
    setVisible: (visible: boolean) => {
      if (visible) {
        getSourceTestLog()
      }
      modalRef.current?.setVisible(visible)
    },
  }))

  return (
    <LogConfirmAlert
      ref={modalRef}
      cancelText={t('setting_basic_source_test_close')}
      confirmText={t('setting_basic_source_test_clear_logs')}
      onConfirm={handleCleanLog}
      showConfirm={!!logText}
      reverseBtn={true}
      middleText={t('setting_basic_source_test_copy_all')}
      onMiddle={copyToClipboard}
      showMiddle={!!logText}
    >
      <View style={styles.logContent} onStartShouldSetResponder={() => true}>
        {logText ? (
          <Text selectable={true} style={{ fontSize: 13, lineHeight: 18 }}>
            {logText}
          </Text>
        ) : (
          <Text size={13}>{t('setting_basic_source_test_no_logs')}</Text>
        )}
      </View>
    </LogConfirmAlert>
  )
})

TestLogModal.displayName = 'TestLogModal'

export default TestLogModal
