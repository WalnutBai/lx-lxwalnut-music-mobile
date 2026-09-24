import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import WyCookie from './Basic/WyCookie'
import TxCookie from './Basic/TxCookie'
import KgCookie from './Basic/KgCookie'
import SerpApiKey from './Basic/SerpApiKey'
import PlatformAccountCard from './PlatformAccountCard'

export default memo(() => {
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const kgCookie = useSettingValue('common.kg_cookie')

  return (
    <>
      <PlatformAccountCard
        accountId="wy"
        platform="网易云音乐"
        cookie={wyCookie}
        cookieInput={
          <>
            <WyCookie />
            <SerpApiKey />
          </>
        }
        onLogin={() => global.app_event.emit('showWyLoginChoice')}
        onLogout={() => {
          global.app_event.emit('wy-cookie-set', '')
          toast('已退出网易云音乐')
        }}
      />
      <PlatformAccountCard
        accountId="tx"
        platform="QQ音乐"
        cookie={txCookie}
        cookieInput={<TxCookie />}
        onLogin={() => global.app_event.emit('showTxLoginChoice')}
        onLogout={() => {
          global.app_event.emit('tx-cookie-set', '')
          toast('已退出QQ音乐')
        }}
      />
      <PlatformAccountCard
        accountId="kg"
        platform="酷狗音乐"
        cookie={kgCookie}
        cookieInput={<KgCookie />}
        onLogin={() => global.app_event.emit('showKgWebLogin')}
        onLogout={() => {
          global.app_event.emit('kg-cookie-set', '')
          toast('已退出酷狗音乐')
        }}
      />
    </>
  )
})
