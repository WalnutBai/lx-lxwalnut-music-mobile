import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input, { type InputType } from '@/components/common/Input'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { updateUserApiSourceUrl } from '@/core/userApi'

export interface UserApiSourceUrlModalType {
  show: (apiId: string, currentUrl?: string) => void
}

export default forwardRef<UserApiSourceUrlModalType, {}>((_props, ref) => {
  const theme = useTheme()
  const alertRef = useRef<ConfirmAlertType>(null)
  const inputRef = useRef<InputType>(null)
  const [visible, setVisible] = useState(false)
  const [apiId, setApiId] = useState('')
  const [url, setUrl] = useState('')
  const t = useI18n()

  useEffect(() => {
    if (!visible) return
    alertRef.current?.setVisible(true)
    inputRef.current?.focus()
  }, [visible])

  useImperativeHandle(ref, () => ({
    show(id, currentUrl) {
      setApiId(id)
      setUrl(currentUrl ?? '')
      setVisible(true)
    },
  }))

  const handleConfirm = () => {
    const target = url.trim()
    if (!/^https?:\/\/[^\s]+$/i.test(target)) {
      toast(t('user_api_source_url_invalid'))
      return
    }
    void updateUserApiSourceUrl(apiId, target)
      .then(() => {
        toast(t('user_api_source_url_saved'))
        alertRef.current?.setVisible(false)
      })
      .catch(() => {
        toast(t('user_api_source_url_invalid'))
      })
  }

  return visible ? (
    <ConfirmAlert
      ref={alertRef}
      title={t('user_api_source_url_title')}
      cancelText={t('cancel')}
      confirmText={t('confirm')}
      onHide={() => setVisible(false)}
      onConfirm={handleConfirm}
    >
      <View style={styles.content}>
        <Text size={12} color={theme['c-font-label']}>
          {t('user_api_source_url_tip')}
        </Text>
        <Input
          ref={inputRef}
          value={url}
          onChangeText={setUrl}
          placeholder="https://example.com/source.js"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={styles.input}
        />
      </View>
    </ConfirmAlert>
  ) : null
})

const styles = createStyle({
  content: {
    flexShrink: 1,
    gap: 10,
  },
  input: {
    minHeight: 40,
  },
})
