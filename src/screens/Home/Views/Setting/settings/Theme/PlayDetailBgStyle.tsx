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
 *
 * 「取色」这一行背后是布尔 `playDetail.bgTint`（不是 bgStyle 的第三档、也没在 `bgStyle` 里加枚举值）：
 * 它与「模糊渐变」共用同一条真高斯链，只决定色板取原始灰紫还是封面主色。
 * 三行统一 `need`（单选、点别的即切换），所以**不要**把任何一行改回可反选 ——
 * 能反选就会出现「一行都没勾」的空档，用户读不出当前到底在跑哪套。
 * 该键与播放详情页设置弹窗「取色 → 封面主色」是同一设置项，两边双向同步。
 *
 * 互斥（2026-10-30）：这三行是**同一个单选组**，任何时刻只有一个勾 ——
 * 「模糊渐变」= 真高斯链 + 原始灰紫色板（`bgTint:false`）、「取色」= 真高斯链 + 封面主色
 * （`bgTint:true`）、「全局模糊」= 不进渐变链（`ImageBackground`）。
 * 取色不是第三条渲染链，它只是同一条链的一个颜色参数（`GradientBackground.tsx` 只看 `maskStyle`），
 * 所以互斥用「两个键一起写」表达，**不给 `bgStyle` 加第三个枚举值**：
 * 加了会被 `config/setting.ts` 的反向白名单改写回 `global`，旧包还会把它落盘，降级不可逆。
 * 前两行都是双键写（`bgStyle` 走回真高斯 + `bgTint` 定色板）；第三行只写 `bgStyle`，`bgTint` 保留不动。
 */
export default memo(() => {
  const t = useI18n()
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const bgTint = useSettingValue('playDetail.bgTint')
  const isTrendGaussian = bgStyle === 'trueGaussianGradient'

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isTrendGaussian && !bgTint}
        need
        label={t('play_detail_setting_bg_style_trueGaussianGradient')}
        onChange={(enable) => {
          if (enable) {
            updateSetting({
              'playDetail.bgStyle': 'trueGaussianGradient',
              'playDetail.bgTint': false,
            })
          }
        }}
      />
      <CheckBoxItem
        check={isTrendGaussian && bgTint}
        need
        label={t('play_detail_setting_bg_tint')}
        helpTitle={t('play_detail_setting_bg_tint')}
        helpDesc={t('play_detail_setting_bg_tint_desc')}
        onChange={(enable) => {
          if (enable) {
            updateSetting({
              'playDetail.bgStyle': 'trueGaussianGradient',
              'playDetail.bgTint': true,
            })
          }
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
