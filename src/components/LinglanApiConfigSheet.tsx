import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Input, { type InputType } from '@/components/common/Input'
import Text from '@/components/common/Text'
import Switch from '@/components/common/Switch'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import useBottomInset from '@/hooks/useBottomInset'
import { updateSetting } from '@/core/common'
import { refreshUserApiRoutes } from '@/core/userApi'
import { LINGLAN_API_BASE } from '@/core/linglanApi'
import { createStyle, toast } from '@/utils/tools'

export interface LinglanApiConfigSheetType {
  show: () => void
}

export default forwardRef<LinglanApiConfigSheetType, {}>((_props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const bottomInset = useBottomInset()
  const savedKey = useSettingValue('common.linglanApiKey')
  const savedUrl = useSettingValue('common.linglanApiUrl')
  const enabled = useSettingValue('common.linglanApiEnabled')

  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const inputRef = useRef<InputType>(null)
  const [apiKey, setApiKey] = useState('')
  const [apiUrl, setApiUrl] = useState(LINGLAN_API_BASE)

  useImperativeHandle(ref, () => ({
    show() {
      setApiKey(String(savedKey ?? ''))
      setApiUrl(String(savedUrl || LINGLAN_API_BASE))
      sheetRef.current?.setVisible(true)
    },
  }))

  const close = () => {
    inputRef.current?.blur()
    sheetRef.current?.setVisible(false)
  }

  const handleSave = () => {
    const key = apiKey.trim()
    const url = apiUrl.trim().replace(/\/+$/, '')
    if (!key) {
      toast(t('linglan_api_key_empty'))
      inputRef.current?.focus()
      return
    }
    if (!/^https?:\/\/[^/?#\s]+(?:\/[^?#\s]*)?$/i.test(url)) {
      toast(t('linglan_api_url_invalid'))
      return
    }
    updateSetting({ 'common.linglanApiKey': key, 'common.linglanApiUrl': url })
    refreshUserApiRoutes()
    toast(t('linglan_api_saved'))
    close()
  }

  const handleClear = () => {
    updateSetting({ 'common.linglanApiKey': '' })
    refreshUserApiRoutes()
    setApiKey('')
    toast(t('linglan_api_cleared'))
    close()
  }

  return (
    <AnimatedSlideUpPanel ref={sheetRef} inline keyboardAware>
      <View
        style={[
          styles.panel,
          {
            backgroundColor: theme['c-popup-background'],
            paddingBottom: 16 + bottomInset,
          },
        ]}
      >
        <View style={[styles.header, styles.headerCloseOnly]}>
          <TouchableOpacity activeOpacity={0.55} onPress={close} style={styles.headerBtn}>
            <Text size={14} color={theme['c-font-label']}>
              {t('close')}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.toggleRow}>
          <Text size={14} color={theme['c-font']}>
            {t('linglan_api_title')}
          </Text>
          <Switch
            value={enabled !== false}
            onChange={(value) => {
              updateSetting({ 'common.linglanApiEnabled': value })
              refreshUserApiRoutes()
            }}
          />
        </View>

        <Text size={13} color={theme['c-font-label']} style={styles.desc}>
          {t('linglan_api_desc')}
        </Text>

        <View style={styles.field}>
          <Text size={13} color={theme['c-font-label']}>
            {t('linglan_api_url')}
          </Text>
          <View
            style={[styles.inputBox, { backgroundColor: theme['c-primary-input-background'] }]}
          >
            <Input
              value={apiUrl}
              onChangeText={setApiUrl}
              placeholder={LINGLAN_API_BASE}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ color: theme['c-font'] }}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text size={13} color={theme['c-font-label']}>
            {t('linglan_api_key')}
          </Text>
          <View
            style={[styles.inputBox, { backgroundColor: theme['c-primary-input-background'] }]}
          >
            <Input
              ref={inputRef}
              value={apiKey}
              onChangeText={setApiKey}
              placeholder={t('linglan_api_key_placeholder')}
              autoCapitalize="none"
              autoCorrect={false}
              clearBtn
              style={{ color: theme['c-font'] }}
            />
          </View>
        </View>

        <Text size={12} color={theme['c-font-label']} style={styles.quality}>
          {t('linglan_api_quality')}
        </Text>

        <View style={styles.actions}>
          {savedKey ? (
            <TouchableOpacity activeOpacity={0.55} onPress={handleClear} style={styles.actionBtn}>
              <Text size={15} color={theme['c-font-label']}>
                {t('linglan_api_clear')}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.actionBtn} />
          )}
          <TouchableOpacity
            activeOpacity={0.55}
            onPress={handleSave}
            style={[styles.actionBtn, styles.actionBtnRight]}
          >
            <Text size={15} color={theme['c-primary-font-active']}>
              {t('linglan_api_save')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </AnimatedSlideUpPanel>
  )
})

const styles = createStyle({
  panel: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerCloseOnly: {
    justifyContent: 'flex-end',
  },
  headerBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  desc: {
    lineHeight: 19,
    marginBottom: 14,
  },
  field: {
    marginBottom: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  inputBox: {
    marginTop: 6,
    height: 42,
    borderRadius: 8,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  quality: {
    lineHeight: 18,
    marginBottom: 14,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  actionBtn: {
    minWidth: 64,
    paddingVertical: 10,
    alignItems: 'center',
  },
  actionBtnRight: {
    alignItems: 'flex-end',
  },
})
