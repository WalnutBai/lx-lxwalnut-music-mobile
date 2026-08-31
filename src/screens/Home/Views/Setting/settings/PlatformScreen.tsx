import { memo, useCallback } from 'react'
import Section from '../components/Section'
import { useI18n } from '@/lang/i18n'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import wyUser from '@/utils/musicSdk/wy/user'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import WyCookie from './Basic/WyCookie'
import TxCookie from './Basic/TxCookie'
import KgCookie from './Basic/KgCookie'
import SerpApiKey from './Basic/SerpApiKey'
import PlatformAccountCard from './PlatformAccountCard'

export default memo(() => {
  const t = useI18n()
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const kgCookie = useSettingValue('common.kg_cookie')

  const loadWyAccount = useCallback(() => wyUser.getUserInfo(wyCookie), [wyCookie])
  const loadTxAccount = useCallback(() => txUser.getUserInfo(), [txCookie])
  const loadKgAccount = useCallback(() => kgUser.getUserInfo(kgCookie), [kgCookie])

  return (
    <>
      <PlatformAccountCard
        platform="网易云音乐"
        cookie={wyCookie}
        loadAccount={loadWyAccount}
        onLogin={() => global.app_event.emit('showWebLogin')}
        onLogout={() => {
          global.app_event.emit('wy-cookie-set', '')
          toast('已退出网易云音乐')
        }}
      />
      <PlatformAccountCard
        platform="QQ音乐"
        cookie={txCookie}
        loadAccount={loadTxAccount}
        onLogin={() => global.app_event.emit('showTxWebLogin')}
        onLogout={() => {
          global.app_event.emit('tx-cookie-set', '')
          toast('已退出QQ音乐')
        }}
      />
      <PlatformAccountCard
        platform="酷狗音乐"
        cookie={kgCookie}
        loadAccount={loadKgAccount}
        onLogin={() => global.app_event.emit('showKgWebLogin')}
        onLogout={() => {
          global.app_event.emit('kg-cookie-set', '')
          toast('已退出酷狗音乐')
        }}
      />
      <Section title={t('setting_platform')} sectionId="setting_platform">
        <WyCookie />
        <TxCookie />
        <KgCookie />
        <SerpApiKey />
      </Section>
    </>
  )
})
