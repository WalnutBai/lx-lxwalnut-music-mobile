import { memo, useCallback } from 'react'
import { View, Text } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import {
  startPolling,
  stopPolling,
  isServiceRunning,
  setKeepAlive,
} from '@/core/xiaoaiService'
import { ensureBatteryOptimizationExempt } from '@/utils/nativeModules/utils'

export default memo(() => {
  const enabled = useSettingValue('common.xiaoai_enabled')
  const keepAlive = useSettingValue('common.xiaomi_keep_alive')

  const handleToggle = useCallback(
    (value: boolean) => {
      updateSetting({ 'common.xiaoai_enabled': value })
      if (value) {
        if (!isServiceRunning()) {
          startPolling()
        }
        if (!keepAlive) {
          updateSetting({ 'common.xiaomi_keep_alive': true })
          void setKeepAlive(true)
        }
        void ensureBatteryOptimizationExempt()
      } else {
        stopPolling()
      }
    },
    [keepAlive],
  )

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label="小爱语音点歌"
        onChange={handleToggle}
      />
      <Text style={styles.hint}>
        {enabled
          ? '服务运行中，对小爱说"播放歌曲xxx"后自动搜歌推送到音箱'
          : '开启后将在后台监听小爱语音指令，实现语音点歌'}
      </Text>
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 10,
    paddingHorizontal: 20,
  },
  hint: {
    marginTop: 4,
    fontSize: 12,
    color: '#888',
    lineHeight: 16,
  },
})
