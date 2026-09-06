import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import DorpDownMenu from '@/components/common/DorpDownMenu'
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
  const qualityMenus = useMemo(
    () => QUALITYS.map((quality) => ({ action: quality, label: t(quality) })),
    [t]
  )
  const modeMenus = useMemo(
    () => [
      { action: 'global', label: '全局设置' },
      { action: 'platform', label: '单个平台设置' },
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
        <DorpDownMenu
          menus={modeMenus}
          activeId={mode}
          onPress={({ action }) => updateMode(action as 'global' | 'platform')}
        >
          <View style={styles.picker}>
            <Text numberOfLines={1}>{mode === 'global' ? '全局设置' : '单个平台设置'}</Text>
          </View>
        </DorpDownMenu>
      </View>
      {mode === 'global' ? (
        <View style={styles.row}>
          <Text>全局音质</Text>
          <DorpDownMenu
            menus={qualityMenus}
            activeId={globalQuality}
            onPress={({ action }) => updateGlobalQuality(action as LX.Quality)}
          >
            <View style={styles.picker}>
              <Text numberOfLines={1}>{t(globalQuality)}</Text>
            </View>
          </DorpDownMenu>
        </View>
      ) : (
        SOURCES.map((source) => {
          const quality = qualityBySource[source] ?? globalQuality
          return (
            <View style={styles.row} key={source}>
              <Text>{t(`source_real_${source}`)}</Text>
              <DorpDownMenu
                menus={qualityMenus}
                activeId={quality}
                onPress={({ action }) => updateSourceQuality(source, action as LX.Quality)}
              >
                <View style={styles.picker}>
                  <Text numberOfLines={1}>{t(quality)}</Text>
                </View>
              </DorpDownMenu>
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
  picker: { minWidth: 110, paddingHorizontal: 10, paddingVertical: 7, alignItems: 'center' },
})
