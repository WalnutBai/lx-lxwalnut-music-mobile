import { memo } from 'react'
import { View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import QualityBySource from '../../components/QualityBySource'
import RelayBySource from '../../components/RelayBySource'
import { useSettingValue } from '@/store/setting/hook'
export default memo(() => {
  const showRelaySetting = useSettingValue('debug.showRelaySetting')
  return (
    <SubTitle title="优先播放的音质（如果可用）">
      <View style={{ gap: 8 }}>
        <QualityBySource kind="play" />
        {showRelaySetting ? <RelayBySource /> : null}
      </View>
    </SubTitle>
  )
})
