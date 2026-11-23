import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import SelectRow from './SelectRow'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { TRY_QUALITYS_LIST } from '@/core/music/utils'

const SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg']
const QUALITYS = [...TRY_QUALITYS_LIST, '128k'].reverse() as LX.Quality[]

type QualitySettingProps = {
  kind: 'play' | 'download'
}

export default memo(({ kind }: QualitySettingProps) => {
  const t = useI18n()
  const playMode = useSettingValue('player.playQualityMode')
  const playQuality = useSettingValue('player.playQuality')
  const playBySource = useSettingValue('player.playQualityBySource')
  const downloadMode = useSettingValue('download.qualityMode')
  const downloadQuality = useSettingValue('download.quality')
  const downloadBySource = useSettingValue('download.qualityBySource')
  const mode = kind === 'play' ? playMode : downloadMode
  const globalQuality = kind === 'play' ? playQuality : downloadQuality
  const qualityBySource = kind === 'play' ? playBySource : downloadBySource
  const qualityOptions = useMemo(
    () => QUALITYS.map((quality) => ({ id: quality as string, label: t(quality) })),
    [t]
  )
  const modeOptions = useMemo(
    () => [
      { id: 'global', label: t('setting_quality_scope_global') },
      { id: 'platform', label: t('setting_quality_scope_platform') },
    ],
    [t]
  )

  const updateMode = (nextMode: 'global' | 'platform') => {
    updateSetting(
      kind === 'play'
        ? { 'player.playQualityMode': nextMode }
        : { 'download.qualityMode': nextMode }
    )
  }

  const updateGlobalQuality = (quality: LX.Quality) => {
    updateSetting(
      kind === 'play' ? { 'player.playQuality': quality } : { 'download.quality': quality }
    )
  }

  const updateSourceQuality = (source: LX.OnlineSource, quality: LX.Quality) => {
    const next = { ...qualityBySource, [source]: quality }
    updateSetting(
      kind === 'play'
        ? { 'player.playQualityBySource': next }
        : { 'download.qualityBySource': next }
    )
  }

  return (
    <View style={styles.container}>
      <SelectRow
        label={
          kind === 'play' ? t('setting_quality_mode_play') : t('setting_quality_mode_download')
        }
        options={modeOptions}
        activeId={mode}
        onSelect={(id) => {
          updateMode(id as 'global' | 'platform')
        }}
        minWidth={150}
      />
      {mode === 'global' ? (
        <SelectRow
          label={t('setting_quality_global')}
          options={qualityOptions}
          activeId={globalQuality}
          onSelect={(id) => {
            updateGlobalQuality(id as LX.Quality)
          }}
          minWidth={150}
        />
      ) : (
        SOURCES.map((source) => {
          const quality = qualityBySource[source] ?? globalQuality
          return (
            <SelectRow
              key={source}
              label={t(`source_real_${source}`)}
              options={qualityOptions}
              activeId={quality}
              onSelect={(id) => {
                updateSourceQuality(source, id as LX.Quality)
              }}
              minWidth={150}
            />
          )
        })
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { gap: 8 },
})
