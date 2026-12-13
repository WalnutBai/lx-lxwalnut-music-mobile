import { memo } from 'react'

import SwitchItem from '../../components/SwitchItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'

type ClickKey = 'list.isClickPlaylistAdd' | 'list.isClickLeaderboardAdd' | 'list.isClickSearchAdd'

const ClickToggle = memo(
  ({
    settingKey,
    label,
    labelEn,
    last,
  }: {
    settingKey: ClickKey
    label: string
    labelEn: string
    last?: boolean
  }) => {
    const value = useSettingValue(settingKey)

    return (
      <SwitchItem
        label={label}
        labelEn={labelEn}
        value={value}
        last={last}
        onChange={(next) => {
          updateSetting({ [settingKey]: next } as Partial<LX.AppSetting>)
        }}
      />
    )
  }
)

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <ClickToggle
        settingKey="list.isClickPlaylistAdd"
        label={t('setting_list_click_action_playlist')}
        labelEn="playlist"
      />
      <ClickToggle
        settingKey="list.isClickLeaderboardAdd"
        label={t('setting_list_click_action_leaderboard')}
        labelEn="board"
      />
      <ClickToggle
        settingKey="list.isClickSearchAdd"
        label={t('setting_list_click_action_search')}
        labelEn="search"
        last
      />
    </>
  )
})
