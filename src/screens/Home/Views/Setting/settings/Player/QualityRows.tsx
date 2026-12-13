import { memo } from 'react'

import { useSettingValue } from '@/store/setting/hook'
import PlayerSwitch from './PlayerSwitch'

const QUALITY_KEYS = ['player.isEnableFlac', 'player.isEnable320k', 'player.isEnable128k'] as const

export const useQualityRowCount = (): number => {
  const flac = useSettingValue('player.isEnableFlac')
  const high = useSettingValue('player.isEnable320k')
  const normal = useSettingValue('player.isEnable128k')
  return [flac, high, normal].filter(Boolean).length
}

export default memo(({ last = false }: { last?: boolean }) => (
  <>
    <PlayerSwitch settingKey="player.isEnableFlac" label="无损 / Hi-Res" labelEn="FLAC" />
    <PlayerSwitch settingKey="player.isEnable320k" label="高品质 320K" labelEn="320K" />
    <PlayerSwitch settingKey="player.isEnable128k" label="标准 128K" labelEn="128K" last={last} />
  </>
))

export { QUALITY_KEYS }
