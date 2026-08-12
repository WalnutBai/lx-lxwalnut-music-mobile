import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Clipboard, View } from 'react-native'
import Text from '@/components/common/Text'
import { clearSourceTestLogs, getSourceTestLogs } from '@/utils/log'
import { toast } from '@/utils/tools'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { styles } from './styles'

export interface TestLogModalHandle {
  setVisible: (visible: boolean) => void
}

const TestLogModal = forwardRef<TestLogModalHandle>((_props, ref) => {
  const [logText, setLogText] = useState('')
  const modalRef = useRef<LogConfirmAlertType>(null)

  const getSourceTestLog = async () => {
    try {
      const log = await getSourceTestLogs()
      const logArr = log.split(/^----lx source test log----\n|\n----lx source test log----\n|\n----lx source test log----$/)
      logArr.reverse()
      const formattedLog = logArr
        .filter(line => line.trim())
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
      toast('复制成功')
    } catch {
      toast('复制失败')
    }
  }

  const handleCleanLog = () => {
    void clearSourceTestLogs().then(() => {
      toast('日志已清空')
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
      cancelText="关闭"
      confirmText="清空日志"
      onConfirm={handleCleanLog}
      showConfirm={!!logText}
      reverseBtn={true}
      middleText="复制全部"
      onMiddle={copyToClipboard}
      showMiddle={!!logText}
    >
      <View style={styles.logContent} onStartShouldSetResponder={() => true}>
        {logText ? (
          <Text selectable={true} style={{ fontSize: 13, lineHeight: 18 }}>
            {logText}
          </Text>
        ) : (
          <Text size={13}>暂无日志</Text>
        )}
      </View>
    </LogConfirmAlert>
  )
})

TestLogModal.displayName = 'TestLogModal'

export default TestLogModal
