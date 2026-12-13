import { memo, useMemo } from 'react'

import { AkRow, AkSeg } from '../../prts'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

export default memo(() => {
  const t = useI18n()
  const addMusicLocationType = useSettingValue('list.addMusicLocationType')

  const options = useMemo(
    () => [
      { id: 'top', label: t('setting_list_add_music_location_type_top') },
      { id: 'bottom', label: t('setting_list_add_music_location_type_bottom') },
    ],
    [t]
  )

  return (
    <AkRow
      label={t('setting_list_add_music_location_type')}
      labelEn="new track"
      active
      right={
        <AkSeg
          options={options}
          activeId={addMusicLocationType}
          onSelect={(id) => {
            updateSetting({ 'list.addMusicLocationType': id as LX.AddMusicLocationType })
          }}
        />
      }
    />
  )
})
