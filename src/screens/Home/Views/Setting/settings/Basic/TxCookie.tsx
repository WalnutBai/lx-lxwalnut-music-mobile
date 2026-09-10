import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import InputItem from '../../components/InputItem'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { memo, useCallback, useEffect } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { checkPlatformAccount } from '@/core/platformAccount'

export default memo(() => {
  const t = useI18n()
  const txCookie = useSettingValue('common.tx_cookie')

  const handleTxCookieChanged = useCallback(
    (text: string) => {
      log.info('[登录][QQ]手动更新 Cookie', { hasCookie: Boolean(text), cookieLength: text.length })
      updateSetting({ 'common.tx_cookie': text })
      if (text && text.length > 50) {
        toast(t('setting_basic_tx_cookie') + ' ' + t('saved'))
      }
    },
    [t]
  )

  useEffect(() => {
    const handleCookieSet = (cookie: string) => {
      log.info('[登录][QQ]收到 Cookie 写入事件', {
        hasCookie: Boolean(cookie),
        cookieLength: cookie.length,
      })
      updateSetting({ 'common.tx_cookie': cookie })
      if (cookie) void checkPlatformAccount('tx')
    }
    global.app_event.on('tx-cookie-set', handleCookieSet)
    return () => global.app_event.off('tx-cookie-set', handleCookieSet)
  }, [])

  return (
    <View style={styles.content}>
      <InputItem
        value={txCookie}
        label={t('setting_basic_tx_cookie')}
        onChanged={handleTxCookieChanged}
        placeholder={t('setting_basic_tx_cookie_placeholder')}
      />
    </View>
  )
})

const styles = createStyle({
  content: {},
})
