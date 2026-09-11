import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import wyApi from '@/utils/musicSdk/wy/user'
import { refreshQQCredential } from '@/utils/musicSdk/tx/login'
import WyCookie from './Basic/WyCookie'
import TxCookie from './Basic/TxCookie'
import KgCookie from './Basic/KgCookie'
import SerpApiKey from './Basic/SerpApiKey'
import PlatformAccountCard from './PlatformAccountCard'

export default memo(() => {
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const kgCookie = useSettingValue('common.kg_cookie')

  const handleWyRefresh = async () => {
    if (!wyCookie) return '请先登录网易云'
    const result = await wyApi.refreshLoginToken(wyCookie, true)
    if (result.success && !result.skipped) return '网易 CK 续杯成功'
    if (result.skipped) return '刚刚已续杯，暂无需重复'
    return '续杯失败，请查看日志'
  }

  const handleTxRefresh = async () => {
    if (!txCookie) return '请先登录 QQ 音乐'
    const result = await refreshQQCredential(txCookie, true)
    if (result.skipped) {
      if (result.reason === 'not musickey credential') return '网页登录 CK 无续杯通道，无需续杯'
      if (result.reason?.startsWith('no refresh_key')) return '该 CK 缺少续杯钥匙，请重新登录一次 QQ 手机号'
      if (result.reason?.startsWith('backoff')) return '刚刚尝试过续杯未成功，请稍后再试'
      return '24 小时内已续杯，暂无需重复'
    }
    if (result.success) return result.rotated ? 'QQ CK 续杯成功（票据已更新）' : 'QQ CK 续杯成功'
    return '续杯失败，请查看日志'
  }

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
        onRefresh={handleWyRefresh}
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
        onRefresh={handleTxRefresh}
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
