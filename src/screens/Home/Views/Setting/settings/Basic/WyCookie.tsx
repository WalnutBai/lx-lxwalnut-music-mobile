import { memo, useEffect } from 'react'
import { View } from 'react-native'
import InputItem, { type InputItemProps } from '../../components/InputItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import CookieManager from '@react-native-cookies/cookies'
import { checkPlatformAccount } from '@/core/platformAccount'

const syncCookieToNative = async (cookie: string) => {
  const domain = 'https://music.163.com'
  try {
    await CookieManager.clearAll(true)

    if (cookie) {
      const cookiePairs = cookie.split(';').map((pair) => pair.trim())
      for (const pair of cookiePairs) {
        const [name, ...valueParts] = pair.split('=')
        if (name && valueParts.length > 0) {
          await CookieManager.set(domain, {
            name: name.trim(),
            value: valueParts.join('=').trim(),
            domain: '.music.163.com',
            path: '/',
          })
        }
      }
    }
  } catch (error) {
    toast('Cookie 同步失败，部分请求可能异常', 'long')
    throw error
  }
}

export default memo(() => {
  const t = useI18n()
  const cookie = useSettingValue('common.wy_cookie')

  const setCookie = (val: string) => {
    log.info('[登录][网易]开始写入 Cookie', { hasCookie: Boolean(val), cookieLength: val.length })
    updateSetting({ 'common.wy_cookie': val })
    void syncCookieToNative(val)
      .then(() => log.info('[登录][网易]Cookie 已写入设置并同步原生'))
      .catch((error) => log.error('[登录][网易]Cookie 同步原生失败', error))
  }

  const handleChanged: InputItemProps['onChanged'] = (text, callback) => {
    callback(text)
    setCookie(text)
  }

  useEffect(() => {
    const handleCookieSet = (cookie: string) => {
      setCookie(cookie)
      if (cookie) void checkPlatformAccount('wy')
    }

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
