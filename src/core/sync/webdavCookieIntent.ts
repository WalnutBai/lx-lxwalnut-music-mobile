import settingState from '@/store/setting/state'
import { contentTarget } from './webdavSharedState'

export type WebDAVCookieIdentity = { accountId: string; accountKind?: 'qq' | 'wechat' }
export type WebDAVCookieIntent = { kind: 'login' } | ({ kind: 'logout' } & Partial<WebDAVCookieIdentity>)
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
