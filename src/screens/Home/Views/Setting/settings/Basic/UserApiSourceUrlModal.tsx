import { forwardRef, useImperativeHandle, useRef, useState, useEffect } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input, { type InputType } from '@/components/common/Input'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { updateUserApiSourceUrl } from '@/core/userApi'

// 2026-12-04: 为历史导入（没有 sourceUrl）的音源提供手动补录更新链接入口。
export interface UserApiSourceUrlModalType {
  show: (apiId: string, currentUrl?: string) => void
}

export default forwardRef<UserApiSourceUrlModalType, {}>((_props, ref) => {
  const alertRef = useRef<ConfirmAlertType>(null)
  const inputRef = useRef<InputType>(null)
  const [visible, setVisible] = useState(false)
  const [apiId, setApiId] = useState('')
  const [url, setUrl] = useState('')
  const t = useI18n()

  useEffect(() => {
    alertRef.current?.setVisible(visible)
  }, [visible])

  useImperativeHandle(ref, () => ({
    show(id, currentUrl) {
      setApiId(id)
      setUrl(currentUrl ?? '')
      setVisible(true)
      requestAnimationFrame(() => inputRef.current?.focus())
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
        <Text size={12} color="#888">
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
