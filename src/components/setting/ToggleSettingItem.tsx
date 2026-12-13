import { memo, useCallback, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import AkSwitch from '@/screens/Home/Views/Setting/prts/AkSwitch'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { Icon } from '@/components/common/Icon'
import { createStyle, tipDialog } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

type BooleanSettingKey = {
  [K in keyof LX.AppSetting]: LX.AppSetting[K] extends boolean ? K : never
}[keyof LX.AppSetting]

interface Props {
  settingKey: BooleanSettingKey
  label: string
  helpTitle?: string
  helpDesc?: string
  disabled?: boolean
  invert?: boolean
  right?: ReactNode
  onChange?: (value: boolean) => void
}

export default memo(
  ({ settingKey, label, helpTitle, helpDesc, disabled = false, invert = false, right, onChange }: Props) => {
    const t = useI18n()
    const { ak, s } = useAk()
    const value = useSettingValue(settingKey)
    const checked = invert ? !value : value

    const handleChange = useCallback(
      (next: boolean) => {
        if (onChange) {
          onChange(next)
          return
        }
        const write = invert ? !next : next
        updateSetting({ [settingKey]: write } as Partial<LX.AppSetting>)
      },
      [onChange, invert, settingKey]
    )

    const handleShowHelp = useCallback(() => {
      void tipDialog({
        title: t((helpTitle ?? label) as any),
        message: t(helpDesc as any),
        btnText: global.i18n.t('understand'),
      })
    }, [helpTitle, helpDesc, label, t])

    const hasHelp = Boolean(helpTitle ?? helpDesc)

    const item = (
      <AkRow
        label={t(label as any)}
        disabled={disabled}
        active={checked}
        onPress={() => {
          handleChange(!checked)
        }}
        right={
          <View style={styles.right}>
            {hasHelp ? (
              <Pressable onPress={handleShowHelp} hitSlop={s(8)} style={{ paddingRight: s(8) }}>
                <Icon rawSize={s(15)} name="help" color={ak.fgMuted} />
              </Pressable>
            ) : null}
            {right}
            <AkSwitch value={checked} onChange={handleChange} disabled={disabled} />
          </View>
        }
      />
    )

    return item
  }
)

const styles = createStyle({
  right: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})
