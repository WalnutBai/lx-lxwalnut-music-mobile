import { View } from 'react-native'
import Text from '../PopupText'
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
 *
 * 2026-10-30 起这一项改读写 `playDetail.bgTint`（布尔），不再写 `playDetail.bgMaskStyle`：
 * 播放页的 effective maskStyle 被 `screens/PlayDetail/index.tsx` 的 `maskStyleOverride`
 * 无条件改写成 tint（`components/PageContent.tsx` 的 `maskStyleIsTintPreset` 判定），
 * `bgMaskStyle` 在播放页没有可观测效果 —— 继续写它就是个「按了没反应」的开关。
 * 主题与布局里的同名开关（`settings/Theme/PlayDetailBgStyle.tsx`）读写同一个键，两边天然同步。
 * 该键是**全局设置**（与 `playDetail.bgStyle` 同类），不参与「四套独立配置」，
 * 所以这里用 `useSettingValue` 而不是 `usePlayDetailProfileValue`。
 */
export default () => {
  const t = useI18n()
  const bgTint = useSettingValue('playDetail.bgTint')
  const bgStyle = useSettingValue('playDetail.bgStyle')

  /*
    互斥（2026-10-30）：主题与布局那边已把「模糊渐变 / 取色 / 全局模糊」做成三选一单选组，
    这里保持它的原始形态 —— 一个勾选框。勾上 = 取色（写 `bgTint:true`），取消 = 回到
    「模糊渐变」的原始灰紫色板；「全局模糊」档不进渐变链，这个维度不存在，所以**禁用**而非隐藏
    （弹窗里本项自带标题与说明，灰着能读到「为什么不可用」；主题页是三行单选、无分组，靠勾选互斥表达）。
  */
  const isDisabled = bgStyle !== 'trueGaussianGradient'

  /*
    2026-09-19：删掉了「参考蒙版」与「加强模糊」两个开关，这里只剩「封面主色」一个。
    2026-10-30：唯一真值迁到 `playDetail.bgTint`；存量里 `bgMaskStyle` 的 tint/tintBlur
    由 `screens/PlayDetail/index.tsx` + `components/PageContent.tsx` 的 override 继续认，
    本项只回答「取不取色」这一件事。
  */
  const isTint = bgTint

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_bg_tint')}</Text>
      <View style={styles.content}>
        <CheckBox
          marginBottom={3}
          marginRight={12}
          check={isTint}
          disabled={isDisabled}
          label={t('play_detail_setting_bg_mask_style_tint')}
          helpTitle={t('play_detail_setting_bg_tint')}
          helpDesc={t('play_detail_setting_bg_tint_desc')}
          onChange={(next) => {
            updateSetting({ 'playDetail.bgTint': next })
          }}
        />
      </View>
    </View>
  )
}
