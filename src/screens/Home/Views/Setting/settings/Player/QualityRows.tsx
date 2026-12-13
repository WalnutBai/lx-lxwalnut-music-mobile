import { memo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { QUALITY_RANK } from '@/core/music/utils'
import { useSettingValue } from '@/store/setting/hook'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import AkGrid from '@/screens/Home/Views/Setting/prts/AkGrid'
import AkGridCell from '@/screens/Home/Views/Setting/prts/AkGridCell'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import DrillRow from '../Basic/DrillRow'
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

const QUALITY_TOTAL = QUALITY_LIST.length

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
] as const

const textOf = (quality?: string) => {
  if (!quality) return '--'
  return QUALITY_TEXT[quality] ?? quality.toUpperCase()
}

const orderOf = (quality?: string) => {
  const index = QUALITY_LIST.findIndex((item) => item.id === quality)
  return index < 0 ? 0 : index + 1
}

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
  const [openKey, setOpenKey] = useState<string | null>(null)
  const isPlatform = mode === 'platform'

  const toggle = (key: string) => {
    setOpenKey((prev) => (prev === key ? null : key))
  }

  const pick = (source: LX.OnlineSource | null, quality: LX.Quality) => {
    if (source) {
      updateSetting({
        'player.playQualityBySource': { ...(bySource ?? {}), [source]: quality },
      })
    } else {
      updateSetting({ 'player.playQuality': quality })
    }
    setOpenKey(null)
  }

  const grid = (source: LX.OnlineSource | null, current: string) => (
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
        labelEn="mode"
        right={
          <AkSeg
            options={QUALITY_MODES.map((item) => ({ id: item.id, label: item.label }))}
            activeId={mode}
            onSelect={(id) => {
              updateSetting({
                'player.playQualityMode': id as LX.AppSetting['player.playQualityMode'],
              })
              setOpenKey(null)
            }}
          />
        }
      />
      <DrillRow
        label={t('setting_quality_global')}
        labelEn="quality"
        value={textOf(playQuality)}
        count={orderOf(playQuality)}
        total={QUALITY_TOTAL}
        expanded={openKey === 'global'}
        onToggle={() => {
          toggle('global')
        }}
      >
        {grid(null, playQuality)}
      </DrillRow>
      {isPlatform
        ? PLATFORMS.map((item, index) => {
            const current = bySource?.[item.id] ?? playQuality
            return (
              <DrillRow
                key={item.id}
                label={t(item.labelKey)}
                labelEn={item.id}
                value={textOf(current)}
                count={orderOf(current)}
                total={QUALITY_TOTAL}
                expanded={openKey === item.id}
                last={index === PLATFORMS.length - 1}
                onToggle={() => {
                  toggle(item.id)
                }}
              >
                {grid(item.id, current)}
              </DrillRow>
            )
          })
        : null}
      <View
        style={{
          height: s(7),
          justifyContent: 'center',
          backgroundColor: ak.tile,
        }}
      >
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: ak.border }} />
      </View>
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
