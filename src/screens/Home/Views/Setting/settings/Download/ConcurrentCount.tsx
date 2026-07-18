import { memo, useCallback } from 'react'
import { View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import InputItem from '../../components/InputItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'

const MAX_COUNT = 3

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const concurrentCount = useSettingValue('download.concurrentCount')

  const handleChanged = useCallback((text: string, callback: (value: string) => void) => {
    const num = parseInt(text, 10)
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

  return (
    <SubTitle title={t('setting_download_concurrent_count')}>
      <InputItem
        value={String(concurrentCount)}
        label={t('setting_download_concurrent_count_label', { count: concurrentCount })}
        onChanged={handleChanged}
        keyboardType="number-pad"
        maxLength={1}
      />
      <Text size={11} color={theme['c-font-label']} style={{ marginTop: 4 }}>
        {t('setting_download_concurrent_count_tip')}
      </Text>
    </SubTitle>
  )
})
