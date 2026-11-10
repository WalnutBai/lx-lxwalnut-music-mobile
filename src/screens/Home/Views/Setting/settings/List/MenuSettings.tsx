import { memo } from 'react'
import { View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle } from '@/utils/tools'

type MenuSettingKey =
  | 'menu.playLater'
  | 'menu.share'
  | 'menu.playMV'
  | 'menu.songDetail'
  | 'menu.dislike'
  | 'menu.downloadOneDrive'
  | 'menu.downloadWebDav'
  | 'menu.downloadWyCloud'

const SettingItem = ({ settingKey, label }: { settingKey: MenuSettingKey; label: string }) => {
  const value = useSettingValue(settingKey)
  return (
    <CheckBox
      check={value}
      onChange={(newValue) => updateSetting({ [settingKey]: newValue })}
      marginRight={0}
    >
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.itemLabel}>
        {label}
      </Text>
    </CheckBox>
  )
}

export default memo(() => {
  const t = useI18n()
  const items: Array<{ key: MenuSettingKey; label: string }> = [
    { key: 'menu.playLater', label: t('play_later') },
    { key: 'menu.downloadOneDrive', label: '下载到 OneDrive' },
    { key: 'menu.playMV', label: '播放MV' },
    { key: 'menu.downloadWebDav', label: '下载到 WebDAV' },
    { key: 'menu.dislike', label: t('dislike') },
    { key: 'menu.downloadWyCloud', label: '下载到网易云盘' },
    { key: 'menu.share', label: t('copy_name') },
    { key: 'menu.songDetail', label: t('music_source_detail') },
  ]

  const rows: Array<Array<{ key: MenuSettingKey; label: string }>> = []
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2))

  return (
    <SubTitle title="菜单设置">
      <View style={styles.grid}>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((item) => (
              <View key={item.key} style={styles.cell}>
                <SettingItem settingKey={item.key} label={item.label} />
              </View>
            ))}
            {row.length % 2 === 1 ? <View style={styles.cell} /> : null}
          </View>
        ))}
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  grid: {
    width: '100%',
    marginTop: 5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cell: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingRight: 8,
  },
  itemLabel: {
    flexShrink: 1,
  },
})
