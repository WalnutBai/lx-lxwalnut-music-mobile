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

  const handleTextChange = useCallback((value: string) => {
    setText(value)
    handleChanged(value, final => setText(String(final)))
  }, [handleChanged])

  return (
    <SubTitle title={t('setting_download_concurrent_count')}>
      <View style={styles.row}>
        <Text size={13} style={styles.label}>
          {t('setting_download_concurrent_count_label', { count: concurrentCount })}
        </Text>
        <TextInput
          style={[styles.input, { color: theme['c-font'] }]}
          value={text}
          onChangeText={handleTextChange}
          keyboardType="number-pad"
          maxLength={1}
          placeholder="1"
          placeholderTextColor={theme['c-font-label']}
        />
      </View>
      <Text size={11} color={theme['c-font-label']} style={{ marginTop: 4 }}>
        {t('setting_download_concurrent_count_tip')}
      </Text>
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
    height: 36,
    paddingHorizontal: 4,
    fontSize: 14,
    textAlign: 'left',
    textAlignVertical: 'center',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128, 128, 128, 0.3)',
  },
})
