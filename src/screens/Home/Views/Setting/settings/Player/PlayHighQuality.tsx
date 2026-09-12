import { memo } from 'react'
import SubTitle from '../../components/SubTitle'
import QualityBySource from '../../components/QualityBySource'
import RelayBySource from '../../components/RelayBySource'
export default memo(() => (
  <SubTitle title="优先播放的音质（如果可用）">
    <QualityBySource kind="play" />
    <RelayBySource />
  </SubTitle>
))
