import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import Select from './Select'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

type RelayTarget = LX.OnlineSource | 'none'

const SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg']

const SOURCE_LABELS: Record<RelayTarget, string> = {
  none: '关闭',
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
}

const ENABLE_OPTIONS = [
  { id: 'disabled', label: '关闭' },
  { id: 'enabled', label: '开启' },
]

export default memo(() => {
  const enabled = useSettingValue('player.relayEnabled')
  const relayBySource = useSettingValue('player.relayBySource')
  const sources = SOURCES

  const targetOptionsBySource = useMemo(
    () =>
      Object.fromEntries(
        sources.map((source) => [
          source,
          [
            { id: 'none' as RelayTarget, label: SOURCE_LABELS.none },
            ...sources
              .filter((item) => item !== source)
              .map((item) => ({ id: item as RelayTarget, label: SOURCE_LABELS[item] })),
          ],
        ])
      ) as Record<LX.OnlineSource, Array<{ id: RelayTarget; label: string }>>,
    [sources]
  )

  const updateTarget = (source: LX.OnlineSource, target: RelayTarget) => {
    updateSetting({
      'player.relayBySource': {
        ...relayBySource,
        [source]: target,
      },
    })
  }

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Text>转播设置</Text>
        <Select
          options={ENABLE_OPTIONS}
          activeId={enabled ? 'enabled' : 'disabled'}
          onSelect={(id) => {
            updateSetting({ 'player.relayEnabled': id === 'enabled' })
          }}
          minWidth={120}
        />
      </View>
      {enabled
        ? sources.map((source) => {
            const target = (relayBySource[source] ?? 'none') as RelayTarget
            return (
              <View style={styles.row} key={source}>
                <Text>{SOURCE_LABELS[source]}</Text>
                <Select
                  options={targetOptionsBySource[source]}
                  activeId={target}
                  onSelect={(id) => {
                    updateTarget(source, id as RelayTarget)
                  }}
                  minWidth={120}
                />
              </View>
            )
          })
        : null}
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
