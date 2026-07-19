import { memo, useState, useCallback, useEffect } from 'react'
import { View, TextInput } from 'react-native'
import SubTitle from '../../components/SubTitle'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast, createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'

const MAX_COUNT = 3

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const concurrentCount = useSettingValue('download.concurrentCount')

  const [text, setText] = useState(String(concurrentCount))

  useEffect(() => {
    setText(String(concurrentCount))
  }, [concurrentCount])

  const handleChanged = useCallback((value: string, callback: (value: string) => void) => {
    const num = parseInt(value, 10)
    let final = 1
    if (!isNaN(num)) {
      if (num > MAX_COUNT) {
        toast(t('setting_download_concurrent_count_tip'))
        final = MAX_COUNT
      } else if (num < 1) {
        final = 1
      } else {
        final = num
      }
    }
    updateSetting({ 'download.concurrentCount': final })
    callback(String(final))
  }, [t])

  // 输入过程中只保留数字字符，但允许空字符串（不立即回写为 1）
  const handleTextChange = useCallback((value: string) => {
    const digits = value.replace(/[^0-9]/g, '').replace(/\n/g, '').slice(0, 1)
    setText(digits)
  }, [])

  // 用户结束输入时才做最终校验与持久化
  const handleBlur = useCallback(() => {
    handleChanged(text, final => setText(String(final)))
  }, [handleChanged, text])

  return (
    <SubTitle title={t('setting_download_concurrent_count')}>
      <View style={styles.row}>
        <Text size={13} style={styles.label}>
          {t('setting_download_concurrent_count_label')}
        </Text>
        <TextInput
          style={[styles.input, { color: theme['c-font'], textAlign: 'center' }]}
          value={text}
          onChangeText={handleTextChange}
          onBlur={handleBlur}
          keyboardType="number-pad"
          multiline={true}
          numberOfLines={1}
          maxLength={1}
          placeholder="1"
          placeholderTextColor={theme['c-font-label']}
        />
        <Text size={13} style={styles.label}>
          {t('setting_download_concurrent_count_label_max', { max: MAX_COUNT })}
        </Text>
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  label: {
    flexShrink: 1,
  },
  input: {
    width: 70,
    minHeight: 40,
    paddingHorizontal: 6,
    paddingVertical: 8,
    fontSize: 16,
    textAlign: 'center',
    textAlignVertical: 'center',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128, 128, 128, 0.3)',
  },
})
