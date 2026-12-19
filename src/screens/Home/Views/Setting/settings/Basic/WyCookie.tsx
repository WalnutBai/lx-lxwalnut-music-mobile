import { memo, useCallback, useEffect } from 'react'
import { View } from 'react-native'
import InputItem, { type InputItemProps } from '../../components/InputItem'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { cancelManualCookieReplacement, replaceManualPlatformCookie } from '@/core/platformAccount'
import { handleManualCookieEdit } from './handleManualCookieEdit'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import CookieManager from '@react-native-cookies/cookies'
import { clearCookiesByDomain } from '@/utils/cookies'
import { normalizeWyCookie } from '@/utils/cookie'

const WY_DOMAIN = 'https://music.163.com'

let nativeSyncQueue: Promise<void> | undefined

const syncCookieToNative = async (cookie: string) => {
  try {
    await clearCookiesByDomain(WY_DOMAIN)

    if (cookie) {
      const cookiePairs = normalizeWyCookie(cookie).split(';').map((pair) => pair.trim())
      await Promise.all(
        cookiePairs.map(async (pair) => {
          const [name, ...valueParts] = pair.split('=')
          if (!name || valueParts.length === 0) return
          await CookieManager.set(WY_DOMAIN, {
            name: name.trim(),
            value: valueParts.join('=').trim(),
            domain: '.music.163.com',
            path: '/',
          })
        })
      )
    }
  } catch (error) {
    toast('Cookie 同步失败，部分请求可能异常', 'long')
    throw error
  }
}

export const enqueueWyCookieNativeSync = (cookie: string) => {
  const sync = async () => {
    if (cookie === settingState.setting['common.wy_cookie']) await syncCookieToNative(cookie)
  }
  const pending = (nativeSyncQueue ? nativeSyncQueue.then(sync) : sync()).catch(() => {
    log.error('ACCOUNT cookie_sync_failed platform=wy stage=sync_native')
  })
  nativeSyncQueue = pending
  void pending.finally(() => {
    if (nativeSyncQueue === pending) nativeSyncQueue = undefined
  })
}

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
