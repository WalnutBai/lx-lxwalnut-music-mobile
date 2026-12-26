import { useSettingValue } from '@/store/setting/hook'
import { cancelManualCookieReplacement, clearManualPlatformCookie, replaceManualPlatformCookie } from '@/core/platformAccount'
import { handleManualCookieEdit } from './handleManualCookieEdit'
import InputItem, { type InputItemProps } from '../../components/InputItem'
import { createStyle } from '@/utils/tools'
import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const kgCookie = useSettingValue('common.kg_cookie')

  const handleKgCookieChanged: InputItemProps['onChanged'] = useCallback((text, restore) => {
    handleManualCookieEdit('kg', replaceManualPlatformCookie('kg', text), restore)
  }, [])
  const onEdited = useCallback(() => cancelManualCookieReplacement('kg'), [])

  return (
    <View style={styles.content}>
      <InputItem
        value={kgCookie}
        label={t('setting_basic_kg_cookie')}
        onChanged={handleKgCookieChanged}
        onEdited={onEdited}
        clearLabel={t('logout')}
        onClear={() => { void clearManualPlatformCookie('kg') }}
        placeholder={t('setting_basic_kg_cookie_placeholder')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    // marginTop: 10,
  },
})
