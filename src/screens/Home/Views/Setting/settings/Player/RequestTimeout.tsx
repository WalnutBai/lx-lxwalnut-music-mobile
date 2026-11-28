import { memo, useMemo } from 'react'
import { View } from 'react-native'

import { type InputItemProps } from '../../components/InputItem'
import InputRowItem from '../../components/InputRowItem'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

export default memo(() => {
  const t = useI18n()
  const mainProcessTimeout = useSettingValue('player.mainProcessTimeout')
  const setMainProcessTimeout = (timeout: string) => {
    updateSetting({ 'player.mainProcessTimeout': timeout })
  }

  const timeout = useMemo(() => {
    const n = parseInt(mainProcessTimeout)
    if (Number.isNaN(n) || n <= 0) return ''
    return n.toString()
  }, [mainProcessTimeout])

  const set: InputItemProps['onChanged'] = (value, callback) => {
    let n: number | string = parseInt(value)
    if (Number.isNaN(n) || n <= 0) n = ''
    n = n.toString()
    callback(n)
    if (mainProcessTimeout === n) return
    setMainProcessTimeout(n)
  }

  return (
    <View style={styles.content}>
      <InputRowItem
        value={timeout}
        label={t('setting_play_main_process_timeout')}
        onChanged={set}
        keyboardType="number-pad"
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 10,
  },
})
