import { memo, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n, type Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'

import Section from '../components/Section'
import FloatingPlayerPosition from './FloatingPlayerPosition'
import IsAutoCleanPlayedList from './Player/IsAutoCleanPlayedList'
import IsHandleAudioFocus from './Player/IsHandleAudioFocus'
import PlayerSegRow from './Player/PlayerSegRow'
import PlayerSwitch from './Player/PlayerSwitch'

type PlayDetailStyle = 'v1' | 'v2' | 'v3'

const STYLE_OPTIONS = [
  { value: 'v1', labelKey: 'play_detail_setting_style_v1' },
  { value: 'v2', labelKey: 'play_detail_setting_style_v2' },
  { value: 'v3', labelKey: 'play_detail_setting_style_v3' },
] satisfies ReadonlyArray<{ value: PlayDetailStyle; labelKey: keyof Message }>

export default memo(() => {
  const t = useI18n()
  const style = useSettingValue('playDetail.style.newUI')
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const currentStyle: PlayDetailStyle =
    style === 'v1' || style === false ? 'v1' : style === 'v3' ? 'v3' : 'v2'

  const styleOptions = useMemo(
    () => STYLE_OPTIONS.map((option) => ({ id: option.value, label: t(option.labelKey) })),
    [t]
  )

  return (
    <Section
      title={t('setting_player_group_behaviour')}
      titleEn="behaviour"
      index="03"
      count={6}
      sectionId="player_behavior"
      defaultExpanded={false}
    >
      <PlayerSegRow
        label={t('play_detail_setting_style')}
        options={styleOptions}
        activeId={currentStyle}
        active
        onSelect={(value) => {
          updateSetting({
            'playDetail.style.newUI': value as PlayDetailStyle,
            'playDetail.bgDynamic': value === 'v3',
          })
        }}
      />
      <IsAutoCleanPlayedList />
      <PlayerSwitch settingKey="player.isCoverCircular" labelKey="setting_player_cover_circular" />
      <IsHandleAudioFocus />
      <PlayerSwitch
        settingKey="player.isOldPlayerStyle"
        labelKey="setting_basic_restore_old_player_style"
      />
      <PlayerSwitch
        settingKey="player.isFixedBottomPlayer"
        labelKey="setting_player_fixed_bottom_player"
        last={isFixedBottomPlayer}
      />
      {isFixedBottomPlayer ? null : <FloatingPlayerPosition />}
    </Section>
  )
})
