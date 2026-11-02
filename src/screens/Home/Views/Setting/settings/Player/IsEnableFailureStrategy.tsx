import { memo, useCallback } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import CheckBox from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const isEnableFailureStrategy = useSettingValue('player.enableFailureStrategy')

  const setEnableFailureStrategy = useCallback((val: boolean) => {
    updateSetting({ 'player.enableFailureStrategy': val })
  }, [])

  return (
    <View style={styles.row}>
      <CheckBox
        check={isEnableFailureStrategy}
        label={t('setting_play_failure_enable') || '同源重取两次'}
        helpDesc="开启后先对当前歌曲同源重取两次，每次限时 5 秒；两次都失败再执行播放失败策略"
        onChange={setEnableFailureStrategy}
      />
    </View>
  )
})

const styles = createStyle({
  row: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128, 128, 128, 0.2)',
    borderRadius: 8,
  },
})
