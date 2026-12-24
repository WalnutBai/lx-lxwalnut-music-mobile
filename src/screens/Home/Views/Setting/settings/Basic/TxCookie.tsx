import { useSettingValue } from '@/store/setting/hook'
import { cancelManualCookieReplacement, clearManualPlatformCookie, replaceManualPlatformCookie } from '@/core/platformAccount'
import InputItem, { type InputItemProps } from '../../components/InputItem'
import { createStyle } from '@/utils/tools'
import { handleManualCookieEdit } from './handleManualCookieEdit'
import { memo, useCallback } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const txCookie = useSettingValue('common.tx_cookie')

  const handleTxCookieChanged: InputItemProps['onChanged'] = useCallback((text, restore) => {
    handleManualCookieEdit('tx', replaceManualPlatformCookie('tx', text), restore)
  }, [])
  const onEdited = useCallback(() => cancelManualCookieReplacement('tx'), [])

  return (
    <View style={styles.content}>
      <InputItem
        value={txCookie}
        label={t('setting_basic_tx_cookie')}
        onChanged={handleTxCookieChanged}
        onEdited={onEdited}
        clearLabel={t('logout')}
        onClear={() => { void clearManualPlatformCookie('tx') }}
        placeholder={t('setting_basic_tx_cookie_placeholder')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {},
})
