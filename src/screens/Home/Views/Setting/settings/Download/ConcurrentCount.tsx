import { memo, useCallback } from 'react'
import { View, Pressable } from 'react-native'
import SubTitle from '../../components/SubTitle'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'

const MAX_COUNT = 3
const MIN_COUNT = 1

export default memo(() => {
  const t = useI18n()
  const concurrentCount = useSettingValue('download.concurrentCount')

  const handleDecrement = useCallback(() => {
    if (concurrentCount > MIN_COUNT) {
      updateSetting({ 'download.concurrentCount': concurrentCount - 1 })
    }
  }, [concurrentCount])

  const handleIncrement = useCallback(() => {
    if (concurrentCount < MAX_COUNT) {
      updateSetting({ 'download.concurrentCount': concurrentCount + 1 })
    }
  }, [concurrentCount])

  return (
    <SubTitle title={t('setting_download_concurrent_count')}>
      <View style={styles.row}>
        <Text size={13} style={styles.label}>
          {t('setting_download_concurrent_count_label')}
        </Text>
        <Pressable
          style={styles.btn}
          disabled={concurrentCount <= MIN_COUNT}
          onPress={handleDecrement}
        >
          <Text size={20} style={concurrentCount <= MIN_COUNT && styles.btnDisabled}>
            -
          </Text>
        </Pressable>
        <Text style={styles.value}>{concurrentCount}</Text>
        <Pressable
          style={styles.btn}
          disabled={concurrentCount >= MAX_COUNT}
          onPress={handleIncrement}
        >
          <Text size={20} style={concurrentCount >= MAX_COUNT && styles.btnDisabled}>
            +
          </Text>
        </Pressable>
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
  btn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  btnDisabled: {
    opacity: 0.3,
  },
  value: {
    minWidth: 20,
    textAlign: 'center',
    fontSize: 16,
  },
})
