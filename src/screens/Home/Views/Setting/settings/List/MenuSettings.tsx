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

  return (
    <SubTitle title="菜单设置">
      <View style={styles.grid}>
        {items.map((item, index) => (
          <View key={item.key} style={[styles.item, index % 2 === 1 && styles.itemSecond]}>
            <SettingItem settingKey={item.key} label={item.label} />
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
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  item: {
    width: '50%',
    minHeight: 40,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  itemSecond: {
    width: '68%',
    marginLeft: '-18%',
  },
  itemLabel: {
    flexShrink: 1,
  },
})
