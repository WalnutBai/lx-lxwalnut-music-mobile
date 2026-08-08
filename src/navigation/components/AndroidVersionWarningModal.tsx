import { memo, useState } from 'react'
import { View, ScrollView, TouchableOpacity } from 'react-native'
import { Navigation } from 'react-native-navigation'

import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { openAppUninstallActivity } from '@/utils/nativeModules/utils'
import { markAndroidVersionWarningShown } from '@/utils/androidVersion'
import Text from '@/components/common/Text'
import ModalContent from './ModalContent'

/**
 * 低安卓版本兼容性警告弹窗
 * 样式与公告弹窗 (AnnouncementModal) 保持一致
 */
const AndroidVersionWarningModal = memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const [isVisible, setIsVisible] = useState(true)

  const handleClose = () => {
    // 用户已看到并关闭弹窗 → 标记已提醒，之后启动不再弹（只提醒一次）
    void markAndroidVersionWarningShown()
    setIsVisible(false)
    setTimeout(() => {
      void Navigation.dismissOverlay(componentId)
    }, 100)
  }

  const handleUninstall = () => {
    void openAppUninstallActivity()
    handleClose()
  }

  if (!isVisible) return null

  return (
    <ModalContent>
      <View style={styles.main}>
        <Text style={[styles.title, { color: theme['c-font'] }]}>
          兼容性提示
        </Text>
        <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
          <Text style={[styles.paragraph, { color: theme['c-font'] }]}>
            你的设备安卓版本过低，下载功能可能会导致频繁闪退崩溃，建议不要使用相关功能。
          </Text>
        </ScrollView>
      </View>
      <View style={styles.btns}>
        <View style={[styles.btnRow, { justifyContent: 'space-between' }]}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
            onPress={handleUninstall}
          >
            <Text color={theme['c-button-font']}>推荐方案</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
            onPress={handleClose}
          >
            <Text color={theme['c-button-font']}>我知道了</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ModalContent>
  )
})

const styles = createStyle({
  main: {
    flexShrink: 1,
    marginTop: 15,
    marginLeft: 15,
    marginRight: 15,
    marginBottom: 10,
  },
  content: {
    flexGrow: 0,
    maxHeight: 250,
  },
  title: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 15,
    fontWeight: 'bold',
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 4,
  },
  btns: {
    paddingBottom: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
    minWidth: 80,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 8,
    paddingRight: 8,
    alignItems: 'center',
    borderRadius: 4,
    marginHorizontal: 4,
  },
})

export default AndroidVersionWarningModal
