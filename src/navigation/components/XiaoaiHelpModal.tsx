import { useState } from 'react'
import { View, ScrollView, TouchableOpacity } from 'react-native'
import { Navigation } from 'react-native-navigation'

import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import Text from '@/components/common/Text'
import ModalContent from './ModalContent'
import { MarkdownText } from './AnnouncementModal'

const XiaoaiHelpModal = ({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const t = useI18n()
  const [isVisible, setIsVisible] = useState(true)

  const handleClose = () => {
    setIsVisible(false)
    setTimeout(() => {
      Navigation.dismissOverlay(componentId)
    }, 100)
  }

  useBackHandler(() => {
    if (!isVisible) return false
    handleClose()
    return true
  }, 'XiaoaiHelpModal')

  if (!isVisible) return null

  return (
    <ModalContent>
      <View style={styles.main}>
        <Text style={[styles.title, { color: theme['c-font'] }]}>{t('xiaomusic_help_title')}</Text>
        <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
          <MarkdownText content={t('xiaomusic_help_md')} />
        </ScrollView>
      </View>
      <View style={styles.btns}>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
          onPress={handleClose}
        >
          <Text color={theme['c-button-font']}>{t('xiaomusic_got_it')}</Text>
        </TouchableOpacity>
      </View>
    </ModalContent>
  )
}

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
    maxHeight: 340,
  },
  title: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 15,
    fontWeight: 'bold',
  },
  btns: {
    paddingBottom: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  actionBtn: {
    paddingTop: 10,
    paddingBottom: 10,
    alignItems: 'center',
    borderRadius: 4,
  },
})

export default XiaoaiHelpModal
