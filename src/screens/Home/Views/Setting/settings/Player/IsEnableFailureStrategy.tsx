import { memo, useCallback } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isEnableFailureStrategy = useSettingValue('player.enableFailureStrategy')

  const setEnableFailureStrategy = useCallback((val: boolean) => {
    updateSetting({ 'player.enableFailureStrategy': val })
  }, [])

  return (
    <CheckBoxItem
      check={isEnableFailureStrategy}
      label={t('setting_play_failure_enable') || '同源重取两次'}
      helpDesc="开启后先对当前歌曲同源重取两次，每次限时 5 秒；两次都失败再执行播放失败策略"
      onChange={setEnableFailureStrategy}
    />
  )
})
