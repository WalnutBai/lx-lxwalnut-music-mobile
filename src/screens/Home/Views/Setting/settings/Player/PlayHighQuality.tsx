import { memo } from 'react'
import { View } from 'react-native'

import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import QualityBySource from '../../components/QualityBySource'
import RelayBySource from '../../components/RelayBySource'
import SubTitle from '../../components/SubTitle'
import { useAk } from '../../prts/useAk'

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
  const showRelaySetting = useSettingValue('debug.showRelaySetting')

  return (
    <SubTitle title={t('setting_play_quality_priority')} titleEn="Quality">
      <View style={{ gap: s(8) }}>
        <QualityBySource kind="play" />
        {showRelaySetting ? <RelayBySource /> : null}
      </View>
    </SubTitle>
  )
})
