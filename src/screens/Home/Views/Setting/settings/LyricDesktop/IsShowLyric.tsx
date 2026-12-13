import { memo, useRef } from 'react'
import { View } from 'react-native'
import { AkRow, AkSwitch } from '@/screens/Home/Views/Setting/prts'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const isEnable = useSettingValue('desktopLyric.enable')
  const desktopLyricEnableRef = useRef<DesktopLyricEnableType>(null)

  const apply = (next: boolean) => {
    desktopLyricEnableRef.current?.setEnabled(next)
  }

  return (
    <View>
      <AkRow
        label={t('setting_lyric_desktop_enable')}
        labelEn="SHOW"
        last={last}
        active={isEnable}
        onPress={() => {
          apply(!isEnable)
        }}
        right={
          <AkSwitch
            value={isEnable}
            onChange={(next) => {
              apply(next)
            }}
          />
        }
      />
      <DesktopLyricEnable ref={desktopLyricEnableRef} />
    </View>
  )
})
