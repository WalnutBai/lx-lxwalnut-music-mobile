import { memo } from 'react'
import { View } from 'react-native'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import SubSectionHeading from '@/screens/Home/Views/Setting/components/SubSectionHeading'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <SubSectionHeading title={t('setting_list_click_action')} />
      <View style={styles.content}>
        <ToggleSettingItem
          settingKey="list.isClickPlaylistAdd"
          label="setting_list_click_action_playlist"
        />
        <ToggleSettingItem
          settingKey="list.isClickLeaderboardAdd"
          label="setting_list_click_action_leaderboard"
        />
        <ToggleSettingItem
          settingKey="list.isClickSearchAdd"
          label="setting_list_click_action_search"
        />
      </View>
    </>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
