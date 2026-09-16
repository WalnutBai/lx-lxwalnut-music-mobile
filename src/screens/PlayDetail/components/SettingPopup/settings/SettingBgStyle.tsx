import { useMemo } from 'react'

import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'
import CheckBox from '@/components/common/CheckBox'

type BgStyle_Type = LX.AppSetting['playDetail.bgStyle']

// 背景风格只保留三项：
// - 全局背景图（＝背景图用主题设置里的全局背景/播放页动态封面，并叠加全局背景模糊＋全局背景不透明度）
// - 模糊渐变·提亮 / 模糊渐变·压暗（真高斯模糊加渐变的两档，共用同一条渲染链路，
//   只换垂直蒙版配色与真高斯模糊强度，见 GradientBackground.tsx 的 GAUSSIAN_VARIANTS）
// 历史值 'gradient' / 'blur' / 'palette' 由 config/setting.ts 的归一化统一迁到 'global'。
//
// ⚠️ 这里的 'global' 标签叫「全局背景图」，**不要**再叫「跟随全局」：
// 同一个「背景风格」分组里的 SettingBgFollowGlobal（背景不透明度 / 模糊度是否跟随全局）
// 才叫「跟随全局」。两者含义正交 —— 这个管「背景图片从哪来」，那个管「调节用谁的档位」。
// 曾经因为两个都叫「跟随全局」导致用户看不懂（2026-09-16 修正）。
//
// ⚠️ 新增枚举值时，除了这里和两份 lang json，还必须同步 config/setting.ts 的脏值白名单，
// 否则新值会被归一化逻辑擦成 'global'（表现为「选了又被弹回去」）。
const BG_STYLE_LIST = [
  'global',
  'trueGaussianGradient',
  'trueGaussianGradientDark',
] as const

const useActive = (id: BgStyle_Type) => {
  const x = useSettingValue('playDetail.bgStyle')
  const isActive = useMemo(() => x == id, [x, id])
  return isActive
}

const Item = ({
  id,
  name,
  change,
}: {
  id: BgStyle_Type
  name: string
  change: (id: BgStyle_Type) => void
}) => {
  const isActive = useActive(id)
  return (
    <CheckBox
      marginBottom={3}
      check={isActive}
      label={name}
      onChange={() => {
        change(id)
      }}
      need
    />
  )
}

export default () => {
  const t = useI18n()
  const list = useMemo(() => {
    return BG_STYLE_LIST.map((id) => ({ id, name: t(`play_detail_setting_bg_style_${id}`) }))
  }, [t])

  const setBgStyle = (id: BgStyle_Type) => {
    updateSetting({ 'playDetail.bgStyle': id })
  }

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <View style={styles.list}>
          {list.map(({ id, name }) => (
            <Item name={name} id={id} key={id} change={setBgStyle} />
          ))}
        </View>
      </View>
    </View>
  )
}
