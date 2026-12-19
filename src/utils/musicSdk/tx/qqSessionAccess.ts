import settingState from '@/store/setting/state'
import { normalizeQQCookie, QQAuthenticationError, readQQCookie } from './qqCookie'
import type { QQRefreshResult, QQSessionSnapshot } from './qqSession'

let session:
  | {
      observe: () => QQSessionSnapshot
      run: (trigger: 'authFailure', snapshot: QQSessionSnapshot) => Promise<QQRefreshResult>
    }
  | undefined

export const bindQQSession = (account: NonNullable<typeof session>) => {
  session = account
}

let fallback: QQSessionSnapshot = { cookie: '', version: 0, accountVersion: 0 }

export const captureQQSession = (): QQSessionSnapshot => {
  if (session) return session.observe()
  const cookie = normalizeQQCookie(settingState.setting['common.tx_cookie'])
  const loginSource = cookie
    ? settingState.setting['common.tx_cookie_source'] || undefined
    : undefined
  if (fallback.cookie !== cookie || fallback.loginSource !== loginSource)
    fallback = {
      cookie,
      version: fallback.version + 1,
      accountVersion: fallback.accountVersion + 1,
      ...(loginSource ? { loginSource } : {}),
    }
  return fallback
}

export const isCurrentQQSession = (snapshot: QQSessionSnapshot) => {
  const current = captureQQSession()
  return snapshot.version === current.version && snapshot.cookie === current.cookie
}

export const isCurrentQQAccount = (snapshot: Pick<QQSessionSnapshot, 'accountVersion'>) =>
  snapshot.accountVersion === captureQQSession().accountVersion

export const verifyQQBusinessRejection = (snapshot: QQSessionSnapshot) =>
  snapshot.cookie && isCurrentQQSession(snapshot)
    ? session?.run('authFailure', snapshot)
    : undefined

export const hasQQAuthenticationRejection = (body: any) =>
  body?.code === 1000 ||
  body?.req_0?.code === 1000 ||
  body?.req_0?.data?.retCode === 1000 ||
  body?.req_0?.data?.result === 1000

export const withQQBusinessAuth = async <Response>(
  snapshot: QQSessionSnapshot,
  readOnly: boolean,
  request: (cookie: string, session: QQSessionSnapshot) => Promise<Response>,
  rejected: (response: Response) => boolean
) => {
  if (!isCurrentQQSession(snapshot)) throw new QQAuthenticationError()
  if (!readOnly && readQQCookie(snapshot.cookie).identityConflict) {
    throw new Error('QQ音乐凭证中的账号标识冲突，请重新登录后再写入歌单')
  }
  const response = await request(snapshot.cookie, snapshot)
  // A refresh rotates the key, not the account that owns the response.
  if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
  if (!rejected(response)) return response

  const verification = verifyQQBusinessRejection(snapshot)
  if (readOnly) {
    const result = await verification
    const current = captureQQSession()
    // Reissue only for the new version returned by this refresh, never after a user account switch.
    if (
      isCurrentQQAccount(snapshot) &&
      current.version !== snapshot.version &&
      (!result || (result.rotated && result.version === current.version))
    ) {
      const retried = await request(current.cookie, current)
      if (isCurrentQQAccount(current) && !rejected(retried)) return retried
    }
  } else {
    void verification
  }
  throw new QQAuthenticationError()
}
