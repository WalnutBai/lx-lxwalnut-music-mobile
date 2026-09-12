import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import DorpDownMenu from '@/components/common/DorpDownMenu'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

type RelayTarget = LX.OnlineSource | 'none'

const SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'qs']

const SOURCE_LABELS: Record<RelayTarget, string> = {
  none: '关闭',
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  qs: '汽水',
}

const ENABLE_MENUS = [
  { action: 'disabled', label: '关闭' },
  { action: 'enabled', label: '开启' },
]

export default memo(() => {
  const enabled = useSettingValue('player.relayEnabled')
  const relayBySource = useSettingValue('player.relayBySource')
  const isQishuiEnabled = useSettingValue('debug.enableQishui')
  const sources = useMemo(
    () => SOURCES.filter((source) => source !== 'qs' || isQishuiEnabled),
    [isQishuiEnabled]
  )

  const targetMenus = useMemo(
    () => [
      { action: 'none' as RelayTarget, label: '关闭' },
      ...sources.map((source) => ({ action: source, label: SOURCE_LABELS[source] })),
    ],
    [sources]
  )

  const targetMenusBySource = useMemo(
    () =>
      Object.fromEntries(
        sources.map((source) => [
          source,
          targetMenus.filter((item) => source === 'qs' || item.action !== 'qs'),
        ])
      ) as Record<LX.OnlineSource, Array<{ action: RelayTarget; label: string }>>,
    [sources, targetMenus]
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
        <DorpDownMenu
          menus={ENABLE_MENUS}
          activeId={enabled ? 'enabled' : 'disabled'}
          onPress={({ action }) => updateSetting({ 'player.relayEnabled': action === 'enabled' })}
        >
          <View style={styles.picker}>
            <Text numberOfLines={1}>{enabled ? '开启' : '关闭'}</Text>
          </View>
        </DorpDownMenu>
      </View>
      {enabled
        ? sources.map((source) => {
            const configuredTarget = (relayBySource[source] ?? 'none') as RelayTarget
            const target = source !== 'qs' && configuredTarget === 'qs' ? 'none' : configuredTarget
            return (
              <View style={styles.row} key={source}>
                <Text>{SOURCE_LABELS[source]}</Text>
                <DorpDownMenu
                  menus={targetMenusBySource[source].filter(
                    (item) => item.action === 'none' || item.action !== source
                  )}
                  activeId={target}
                  onPress={({ action }) => updateTarget(source, action as RelayTarget)}
                >
                  <View style={styles.picker}>
                    <Text numberOfLines={1}>{SOURCE_LABELS[target]}</Text>
                  </View>
                </DorpDownMenu>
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
  picker: { minWidth: 110, paddingHorizontal: 10, paddingVertical: 7, alignItems: 'center' },
})
