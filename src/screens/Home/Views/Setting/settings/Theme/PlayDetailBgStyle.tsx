import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

/**
 * 播放详情页「背景风格」在主题设置区的快捷入口。
 * 与播放详情页设置弹窗里的「模糊渐变」「全局模糊」是**同一设置项**
 * （`playDetail.bgStyle`），这里只是两个入口，改动双向同步。
 *
 * bgStyle 是单选、没有空档，所以沿用播放详情页的 `need` 语义：
 * 已选中的那档再点不取消，点另一档即切换。
 */
export default memo(() => {
  const t = useI18n()
  const bgStyle = useSettingValue('playDetail.bgStyle')

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={bgStyle === 'trueGaussianGradient'}
        need
        label={t('play_detail_setting_bg_style_trueGaussianGradient')}
        onChange={(enable) => {
          if (enable) updateSetting({ 'playDetail.bgStyle': 'trueGaussianGradient' })
        }}
      />
      <CheckBoxItem
        check={bgStyle === 'global'}
        need
        label={t('play_detail_setting_bg_style_global')}
        onChange={(enable) => {
          if (enable) updateSetting({ 'playDetail.bgStyle': 'global' })
        }}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
