import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import CheckBox from '@/components/common/CheckBox'
import styles from './style'

/**
 * 「背景不透明度 / 模糊度」是否跟随全局。
 *
 * 开启（默认）时，播放详情页背景用「设置 → 主题设置 → 主题布局」里的
 * 全局背景不透明度 / 全局背景模糊；关闭后改用下面两个滑块的值。
 *
 * 该开关与两个滑块都属于「四套独立配置」（样式一/二 × 横竖屏），
 * 写入会由 core/playDetailProfile.ts 归档到当前方向的档案。
 */
export default ({ inline = false }: { inline?: boolean } = {}) => {
  const t = useI18n()
  const isFollowGlobal = useSettingValue('playDetail.bgFollowGlobal')
  const setFollowGlobal = (isFollow: boolean) => {
    updateSetting({ 'playDetail.bgFollowGlobal': isFollow })
  }

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isFollowGlobal}
          label={t('play_detail_setting_bg_follow_global')}
          helpTitle={t('play_detail_setting_bg_follow_global')}
          helpDesc={t('play_detail_setting_bg_follow_global_desc')}
          onChange={setFollowGlobal}
        />
      </View>
    </View>
  )
}
