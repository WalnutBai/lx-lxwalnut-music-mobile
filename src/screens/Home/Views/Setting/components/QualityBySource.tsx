import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Select from './Select'
import Text from '@/components/common/Text'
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
      { id: 'global', label: '全局设置' },
      { id: 'platform', label: '单个平台设置' },
    ],
    []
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
      <View style={styles.row}>
        <Text>{kind === 'play' ? '音质模式' : '下载音质模式'}</Text>
        <Select
          options={modeOptions}
          activeId={mode}
          onSelect={(id) => {
            updateMode(id as 'global' | 'platform')
          }}
          minWidth={150}
        />
      </View>
      {mode === 'global' ? (
        <View style={styles.row}>
          <Text>全局音质</Text>
          <Select
            options={qualityOptions}
            activeId={globalQuality}
            onSelect={(id) => {
              updateGlobalQuality(id as LX.Quality)
            }}
            minWidth={150}
          />
        </View>
      ) : (
        SOURCES.map((source) => {
          const quality = qualityBySource[source] ?? globalQuality
          return (
            <View style={styles.row} key={source}>
              <Text>{t(`source_real_${source}`)}</Text>
              <Select
                options={qualityOptions}
                activeId={quality}
                onSelect={(id) => {
                  updateSourceQuality(source, id as LX.Quality)
                }}
                minWidth={150}
              />
            </View>
          )
        })
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { gap: 8 },
  row: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
})
