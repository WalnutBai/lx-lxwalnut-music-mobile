import { memo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { QUALITY_RANK } from '@/core/music/utils'
import { useSettingValue } from '@/store/setting/hook'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import AkGrid from '@/screens/Home/Views/Setting/prts/AkGrid'
import AkGridCell from '@/screens/Home/Views/Setting/prts/AkGridCell'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import IsEnableAudioPreload from './IsEnableAudioPreload'
import IsEnableCacheValidation from './IsEnableCacheValidation'
import PlayerSwitch from './PlayerSwitch'

const QUALITY_TEXT: Record<string, string> = {
  master: 'Master',
  atmos_plus: 'Atmos2.0',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192k',
  '128k': '128k',
}

const QUALITY_LIST = [...QUALITY_RANK].reverse().map((id) => ({
  id,
  label: QUALITY_TEXT[id] ?? id.toUpperCase(),
}))

const QUALITY_MODES = [
  { id: 'global', label: '全局' },
  { id: 'platform', label: '单平台' },
] as const

const PLATFORMS = [
  { id: 'kw', labelKey: 'source_kw' },
  { id: 'kg', labelKey: 'source_kg' },
  { id: 'tx', labelKey: 'source_real_tx' },
  { id: 'wy', labelKey: 'source_wy' },
  { id: 'mg', labelKey: 'source_mg' },
  { id: 'qs', labelKey: 'source_qs' },
] as const

const ROW_COUNT_GLOBAL = 6
const ROW_COUNT_PLATFORM = 10

export const useQualityRowCount = (): number => {
  const mode = useSettingValue('player.playQualityMode')
  return mode === 'platform' ? ROW_COUNT_PLATFORM : ROW_COUNT_GLOBAL
}

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const mode = useSettingValue('player.playQualityMode')
  const playQuality = useSettingValue('player.playQuality')
  const bySource = useSettingValue('player.playQualityBySource')
  const [activeSource, setActiveSource] = useState<string | null>(null)
  const isPlatform = mode === 'platform'
  const activePlatform = PLATFORMS.find((item) => item.id === activeSource) ?? PLATFORMS[0]

  const pick = (source: LX.OnlineSource | 'qs' | null, quality: LX.Quality) => {
    if (source) {
      updateSetting({
        'player.playQualityBySource': { ...(bySource ?? {}), [source]: quality },
      })
    } else {
      updateSetting({ 'player.playQuality': quality })
    }
  }

  const grid = (source: LX.OnlineSource | 'qs' | null, current: string) => (
    <AkGrid style={{ width: '100%' }}>
      {QUALITY_LIST.map((item, index) => (
        <AkGridCell
          key={item.id}
          label={item.label}
          odd={index % 2 === 0}
          active={current === item.id}
          onPress={() => {
            pick(source, item.id)
          }}
        />
      ))}
    </AkGrid>
  )

  return (
    <>
      <AkRow
        label={t('setting_quality_mode_play')}
        right={
          <AkSeg
            options={QUALITY_MODES.map((item) => ({ id: item.id, label: item.label }))}
            activeId={mode}
            onSelect={(id) => {
              updateSetting({
                'player.playQualityMode': id as LX.AppSetting['player.playQualityMode'],
              })
            }}
          />
        }
      />
      {isPlatform ? (
        <>
          <View style={{ paddingTop: s(8), paddingBottom: s(4) }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ flexGrow: 1 }}
            >
              <View style={{ paddingHorizontal: s(12) }}>
                <AkSeg
                  size="sm"
                  options={PLATFORMS.map((item) => ({ id: item.id, label: t(item.labelKey) }))}
                  activeId={activePlatform.id}
                  onSelect={setActiveSource}
                  plain
                  fontSize={13.5}
                />
              </View>
            </ScrollView>
          </View>
          {grid(
            activePlatform.id,
            bySource?.[activePlatform.id] ?? playQuality
          )}
        </>
      ) : (
        grid(null, playQuality)
      )}
      <View style={{ height: s(7) }} />
      <IsEnableAudioPreload />
      <IsEnableCacheValidation />
      <PlayerSwitch
        settingKey="playDetail.isShowQuality"
        labelKey="play_detail_setting_show_quality"
      />
      <PlayerSwitch
        settingKey="playDetail.isShowSource"
        labelKey="play_detail_setting_show_source"
        last
      />
    </>
  )
})
