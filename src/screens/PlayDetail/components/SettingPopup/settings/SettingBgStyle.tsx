import { useCallback, useMemo } from 'react'

import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { confirmDialog } from '@/utils/tools'
import styles from './style'
import CheckBox from '@/components/common/CheckBox'

type BgStyle_Type = LX.AppSetting['playDetail.bgStyle']

// 背景风格只保留两项：全局背景图、模糊渐变（真高斯模糊加渐变）。
// 历史值 'gradient' / 'blur' / 'palette' 由 config/setting.ts 的归一化统一迁到 'global'。
const BG_STYLE_LIST = ['global', 'trueGaussianGradient'] as const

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
  const currentBgStyle = useSettingValue('playDetail.bgStyle')
  const list = useMemo(() => {
    return BG_STYLE_LIST.map((id) => ({ id, name: t(`play_detail_setting_bg_style_${id}`) }))
  }, [t])

  /*
    真高斯的性能门控 —— 对齐参考实现（它的 `playDetail.isUseTrueGaussianBlur` 是带确认弹窗的 opt-in）。

    真高斯在部分页面（半屏渐变的详情页头部、抽屉、播放列表）开销明显，低端设备上尤其容易掉帧，
    所以**首次**切到这一档先让用户确认；取消则完全不写设置 —— CheckBox 是受控组件
    （勾选状态来自 useSettingValue），设置没变它就会自己回到未选中。
    已经是该档时不再重复弹窗，避免每次进设置页都烦一次。
  */
  const setBgStyle = useCallback(async (id: BgStyle_Type) => {
    if (id === 'trueGaussianGradient' && currentBgStyle !== 'trueGaussianGradient') {
      const confirmed = await confirmDialog({
        title: t('play_detail_setting_true_gaussian_blur_confirm_title'),
        message: t('play_detail_setting_true_gaussian_blur_confirm_message'),
        confirmButtonText: t('play_detail_setting_true_gaussian_blur_confirm_enable'),
      })
      if (!confirmed) return
    }
    updateSetting({ 'playDetail.bgStyle': id })
  }, [currentBgStyle, t])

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
