import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import CheckBox from '@/components/common/CheckBox'
import styles from './style'

/**
 * 「模糊渐变」档的背景蒙版预设。
 *
 * 为什么做成独立开关而不是一串单选档位：
 * 蒙版的手感靠改代码很难调准 —— 2026-09-18 先后按参考实现的 alpha 曲线、7 层结构改过两轮，
 * 一次「太淡」一次「太浓」，都被判不如原始版本，根因是**一次改了太多变量、改坏了无法归因**。
 * 于是把互不干扰的单变量拆成开关，让用户在自己的设备上直接试：
 *
 * - 封面主色：**只换颜色** —— 五档不透明度与 offset 一个不动
 * - 参考蒙版：**只换蒙版结构** —— 单层五档 → 参考实现的两层渐变（主渐变 + 内容护盾），
 *             颜色由封面主色派生、alpha 用参考原值；模糊强度 / 柔化层 / 几何都不动
 * - 加强模糊：**只换模糊强度** —— 蒙版一个不动
 *
 * 「封面主色」与「参考蒙版」是**互斥**的（两者都是「颜色方案」，同时开没有意义），
 * 勾选一个会自动取消另一个；「加强模糊」独立，可与任一组合。
 * 全部状态落在 `playDetail.bgMaskStyle` 一个枚举里（见 types/app_setting.d.ts）。
 * 该键是**全局设置**（与 `playDetail.bgStyle` 同类），不参与「四套独立配置」，
 * 所以这里用 `useSettingValue` 而不是 `usePlayDetailProfileValue`。
 */
export default () => {
  const t = useI18n()
  const maskStyle = useSettingValue('playDetail.bgMaskStyle')

  /*
    2026-09-19：删掉了「参考蒙版」与「加强模糊」两个开关，这里只剩「封面主色」一个。
    存量值里可能还有 `tintBlur`（封面主色 + 加强模糊），样式判定要一并认下来，
    否则界面上会显示成未选中、而渲染仍走旧组合。关掉开关一律打回 `original`。
  */
  const isTint = maskStyle === 'tint' || maskStyle === 'tintBlur'

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_bg_mask_style')}</Text>
      <View style={styles.content}>
        <CheckBox
          marginBottom={3}
          marginRight={12}
          check={isTint}
          label={t('play_detail_setting_bg_mask_style_tint')}
          helpTitle={t('play_detail_setting_bg_mask_style')}
          helpDesc={t('play_detail_setting_bg_mask_style_desc')}
          onChange={(next) => {
            updateSetting({ 'playDetail.bgMaskStyle': next ? 'tint' : 'original' })
          }}
        />
      </View>
    </View>
  )
}
