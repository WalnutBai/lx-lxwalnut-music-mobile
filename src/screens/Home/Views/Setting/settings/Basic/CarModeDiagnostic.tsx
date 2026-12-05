import { memo, useCallback, useState } from 'react'
import { Modal, View, ScrollView, TouchableOpacity } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, clipboardWriteText, toast } from '@/utils/tools'
import { getDiagnosticReport } from '@/utils/landscape'

/**
 * 车机模式诊断面板（真机排查用）。
 * 生产构建会剥离 console.log，导致 logcat 看不到 JS 判定日志；这里直接把
 * 内存诊断缓冲显示在 APP 内，用户截图即可，无需 adb / 无线调试。
 */
export default memo(() => {
  const theme = useTheme()
  const [visible, setVisible] = useState(false)
  const [report, setReport] = useState('')

  const open = useCallback(() => {
    setReport(getDiagnosticReport())
    setVisible(true)
  }, [])

  const refresh = useCallback(() => {
    setReport(getDiagnosticReport())
    toast('已刷新')
  }, [])

  const copy = useCallback(() => {
    clipboardWriteText(report)
    toast('已复制诊断信息')
  }, [report])

  return (
    <>
      <TouchableOpacity style={styles.row} onPress={open} activeOpacity={0.6}>
        <Text size={14} color={theme['c-font']}>
          车机诊断（点击查看信号）
        </Text>
        <Text size={13} color={theme['c-font-label']}>
          ›
        </Text>
      </TouchableOpacity>

      <Modal
        visible={visible}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setVisible(false)}>
        <View style={[styles.modal, { backgroundColor: theme['c-app-background'] }]}>
          <View style={styles.header}>
            <Text size={16} color={theme['c-font']}>
              车机诊断
            </Text>
            <TouchableOpacity onPress={() => setVisible(false)} activeOpacity={0.6}>
              <Text size={14} color={theme['c-font-label']}>
                关闭
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.actionBtn} onPress={refresh} activeOpacity={0.6}>
              <Text size={14} color={theme['c-primary']}>
                刷新
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={copy} activeOpacity={0.6}>
              <Text size={14} color={theme['c-primary']}>
                复制
              </Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.scroll}>
            <Text size={11} color={theme['c-font']} selectable>
              {report}
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 15,
    paddingRight: 15,
    paddingTop: 12,
    paddingBottom: 12,
  },
  modal: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 15,
    paddingRight: 15,
    paddingTop: 45,
    paddingBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    paddingLeft: 10,
    paddingRight: 10,
    paddingBottom: 8,
  },
  actionBtn: {
    paddingLeft: 10,
    paddingRight: 10,
    paddingTop: 6,
    paddingBottom: 6,
    marginRight: 8,
  },
  scroll: {
    flex: 1,
    paddingLeft: 12,
    paddingRight: 12,
    paddingBottom: 30,
  },
})
