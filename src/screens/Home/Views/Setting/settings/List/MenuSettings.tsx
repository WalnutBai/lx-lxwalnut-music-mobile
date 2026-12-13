import { memo, useMemo } from 'react'

import SwitchItem from '../../components/SwitchItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'

type MenuSettingKey =
  | 'menu.playLater'
  | 'menu.share'
  | 'menu.playMV'
  | 'menu.songDetail'
  | 'menu.dislike'
  | 'menu.downloadOneDrive'
  | 'menu.downloadWebDav'
  | 'menu.downloadWyCloud'

interface RowProps {
  settingKey: MenuSettingKey
  label: string
  labelEn: string
  last?: boolean
}

const MenuRow = memo(({ settingKey, label, labelEn, last }: RowProps) => {
  const value = useSettingValue(settingKey)

  return (
    <SwitchItem
      label={label}
      labelEn={labelEn}
      value={value}
      last={last}
      onChange={(next) => {
        updateSetting({ [settingKey]: next } as Partial<LX.AppSetting>)
      }}
    />
  )
})

export default memo(() => {
  const t = useI18n()

  const items = useMemo<Array<{ key: MenuSettingKey; label: string; labelEn: string }>>(
    () => [
      { key: 'menu.dislike', label: t('dislike'), labelEn: 'dislike' },
      { key: 'menu.playLater', label: t('play_later'), labelEn: 'later' },
      { key: 'menu.playMV', label: '播放MV', labelEn: 'mv' },
      { key: 'menu.share', label: t('copy_name'), labelEn: 'share' },
      { key: 'menu.songDetail', label: t('music_source_detail'), labelEn: 'detail' },
      { key: 'menu.downloadWyCloud', label: '下载到网易云盘', labelEn: 'wy cloud' },
      { key: 'menu.downloadWebDav', label: '下载到 WebDAV', labelEn: 'webdav' },
      { key: 'menu.downloadOneDrive', label: '下载到 OneDrive', labelEn: 'onedrive' },
    ],
    [t]
  )

  return (
    <>
      {items.map((item, index) => (
        <MenuRow
          key={item.key}
          settingKey={item.key}
          label={item.label}
          labelEn={item.labelEn}
          last={index === items.length - 1}
        />
      ))}
    </>
  )
})
