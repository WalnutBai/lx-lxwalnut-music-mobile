import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import CheckBoxItem from '../../components/CheckBoxItem'

/**
 * 沉浸式全屏
 * 勾选：内容铺到状态栏/导航栏下方（本仓库默认的全屏样式）
 * 取消：交回系统避让，内容自动排在导航栏上方（上游 lx_n / 早期版本的行为）
 */
export default memo(() => {
  const t = useI18n()
  const immersiveFullscreen = useSettingValue('common.immersiveFullscreen') ?? true

  const setImmersiveFullscreen = useCallback((value: boolean) => {
    updateSetting({ 'common.immersiveFullscreen': value })
  }, [])

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={immersiveFullscreen}
        label={t('setting_other_immersive_fullscreen')}
        onChange={setImmersiveFullscreen}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
