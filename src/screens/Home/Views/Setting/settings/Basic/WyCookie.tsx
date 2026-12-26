import { memo, useCallback, useEffect } from 'react'
import { View } from 'react-native'
import InputItem, { type InputItemProps } from '../../components/InputItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { cancelManualCookieReplacement, clearManualPlatformCookie, replaceManualPlatformCookie } from '@/core/platformAccount'
import { handleManualCookieEdit } from './handleManualCookieEdit'
import { createStyle } from '@/utils/tools'
import { enqueueWyCookieNativeSync } from '@/utils/wyCookieNativeSync'
export { enqueueWyCookieNativeSync } from '@/utils/wyCookieNativeSync'

export default memo(() => {
  const t = useI18n()
  const cookie = useSettingValue('common.wy_cookie')

  const handleChanged: InputItemProps['onChanged'] = useCallback((text, restore) => {
    handleManualCookieEdit('wy', replaceManualPlatformCookie('wy', text, enqueueWyCookieNativeSync), restore)
  }, [])
  const onEdited = useCallback(() => cancelManualCookieReplacement('wy'), [])

  useEffect(() => {
    const handleCookieSet = () => enqueueWyCookieNativeSync(settingState.setting['common.wy_cookie'])
    global.app_event.on('wy-cookie-set', handleCookieSet)
    return () => {
      global.app_event.off('wy-cookie-set', handleCookieSet)
    }
  }, [])

  return (
    <View style={styles.content}>
      <InputItem
        value={cookie}
        label={t('setting_basic_wy_cookie')}
        onChanged={handleChanged}
        onEdited={onEdited}
        clearLabel={t('logout')}
        onClear={() => { void clearManualPlatformCookie('wy', enqueueWyCookieNativeSync) }}
        placeholder={t('setting_basic_wy_cookie_placeholder')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    // marginTop: 10,
  },
})
