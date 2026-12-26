import settingState from '@/store/setting/state'
import { contentTarget, digest } from './webdavSharedState'
import { readQQCookie } from '@/utils/musicSdk/tx/qqCookie'

export type WebDAVCookieIdentity = { accountId: string; accountKind?: 'qq' | 'wechat' }
export type WebDAVCookieRenewal = { kind: 'renewal'; before: string; after: string; observedRemote?: string; explicitLogin?: boolean }
export type WebDAVCookieIntent = { kind: 'login' } | ({ kind: 'logout' } & Partial<WebDAVCookieIdentity>) | WebDAVCookieRenewal
type Platform = 'tx' | 'wy' | 'kg'

const targetKey = (platform: Platform) => contentTarget(settingState.setting, 'cookies.json').key + ':' + platform

export const currentCookieIntent = (platform: Platform, target?: string): WebDAVCookieIntent | undefined =>
  settingState.setting['sync.webdav.cookieIntents']?.[target ? target + ':' + platform : targetKey(platform)]

export const cookieIntentPatch = (platform: Platform, intent?: WebDAVCookieIntent): Partial<LX.AppSetting> => {
  const settings = settingState.setting
  if (!settings['sync.webdav.url']) return {}
  const key = targetKey(platform)
  const intents = { ...settings['sync.webdav.cookieIntents'] }
  if (intent) intents[key] = !settings['sync.webdav.syncCookies'] && intent.kind === 'logout'
    ? { kind: 'logout' } : intent
  else delete intents[key]
  return { 'sync.webdav.cookieIntents': intents }
}

// The exact Cookie hashes keep a pending renewal scoped to its account, configuration and rotation.
export const renewalCookieIntentPatch = (platform: Platform, before: string, after: string, observedRemote?: string): Partial<LX.AppSetting> => {
  const settings = settingState.setting
  if (!settings['sync.webdav.url'] || !settings['sync.webdav.syncCookies'] || !settings['sync.webdav.autoSync'] ||
      !before || before === after) return {}
  if (platform === 'tx') {
    const source = settings['common.tx_cookie_source']
    const credential = readQQCookie(before)
    if (source === 'native' || credential.refreshKey || credential.identityConflict || credential.loginSource === 'native' ||
        (source !== 'web' && credential.loginSource !== 'web')) return {}
  }
  const hash = (cookie: string) => digest([cookie, platform === 'tx' ? 'web' : undefined])
  const previous = currentCookieIntent(platform)
  const previousHash = hash(before)
  const lineage = previous?.kind === 'renewal' && previous.after === previousHash ? previous : undefined
  return cookieIntentPatch(platform, {
    kind: 'renewal', before: previousHash, after: hash(after),
    observedRemote: observedRemote ?? lineage?.observedRemote ?? lineage?.before,
    explicitLogin: previous?.kind === 'login' || lineage?.explicitLogin,
  })
}
