import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import CheckBox from '@/components/common/CheckBox'
import styles from './style'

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
