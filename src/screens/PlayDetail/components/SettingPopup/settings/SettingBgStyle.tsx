import { useCallback, useMemo } from 'react'

import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'
import CheckBox from '@/components/common/CheckBox'

type BgStyle_Type = LX.AppSetting['playDetail.bgStyle']

/**
 * 「背景风格」的单选项 —— 两档互斥，用 `id` 指定本实例渲染哪一档：
 * - `trueGaussianGradient`「模糊渐变」：封面渐变 + 原生真高斯（参数化，见 core/bgTune.ts）；
 * - `global`「全局模糊」：走 ImageBackground，显示全局 / 自定义 / 动态封面背景图，
 *   叠加全局或播放详情页独立的模糊度与不透明度（即原来的「全局背景图」，2026-09-19 改名）。
 *
 * ⚠️ 两档在面板里**不在同一行**（模糊渐变单独一行；全局模糊与「跟随全局配置」并排），
 * 所以由 `SettingPopup/index.tsx` 决定摆位，本组件只负责一项的渲染。
 * 两处**都必须传 `inline`**：非 inline 的 `styles.container` 自带 `paddingLeft: 15`，
 * 会让「模糊渐变」比下一行的「全局模糊」右移 15px、看起来没对齐。
 *
 * `need` = 选中即锁定、再点不取消，避免出现「两档都没选」的空档（单选语义）。
 */
export default ({
  id = 'trueGaussianGradient',
  inline = false,
}: {
  id?: BgStyle_Type
  inline?: boolean
} = {}) => {
  const t = useI18n()
  const currentBgStyle = useSettingValue('playDetail.bgStyle')
  const isActive = useMemo(() => currentBgStyle === id, [currentBgStyle, id])

  const setBgStyle = useCallback(() => {
    updateSetting({ 'playDetail.bgStyle': id })
  }, [id])

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isActive}
          label={t(`play_detail_setting_bg_style_${id}`)}
          onChange={setBgStyle}
          need
        />
      </View>
    </View>
  )
}
