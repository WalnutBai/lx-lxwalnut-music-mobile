import {
  normalizeQQCookie,
  parseQQCookieCredential,
  QQAuthenticationError,
  qqRenewalDue,
  QQ_RETRY_BACKOFF,
  readQQCookie,
  type QQLoginKind,
} from './qqCookie'

export interface QQSessionSnapshot {
  cookie: string
  version: number
  accountVersion: number
  loginSource?: 'web' | 'native'
}

export type QQSessionStatus =
  | 'loggedOut'
  | 'incomplete'
  | 'checking'
  | 'valid'
  | 'expired'
  | 'error'
export type QQCheckTrigger =
  | 'startup'
  | 'foreground'
  | 'hourly'
  | 'verify'
  | 'cookie'
  | 'authFailure'
  | 'manual'
export type QQRefreshResult = {
  success: boolean
  rotated?: boolean
  skipped?: boolean
  reason?: string
  version?: number
}
export type QQRenewal = { result: 'ok'; cookie: string } | { result: 'rejected' | 'unknown' }

export const createQQSession = <Profile>(dependencies: {
  getCookie: () => string
  getLoginSource?: () => QQSessionSnapshot['loginSource']
  writeCookie: (cookie: string) => void
  verify: (cookie: string, mode: 'profile' | 'renewed-key') => Promise<Profile>
  renew: (cookie: string, kind: QQLoginKind) => Promise<QQRenewal>
  setStatus: (
    snapshot: QQSessionSnapshot,
    status: QQSessionStatus,
    profile?: Profile,
    previousCookie?: string
  ) => void
  onCheckResult?: (
    trigger: QQCheckTrigger,
    snapshot: QQSessionSnapshot,
    active: QQSessionSnapshot,
    result: QQRefreshResult
  ) => void
  now?: () => number
}) => {
  const now = dependencies.now ?? Date.now
  let raw = ''
  let current: QQSessionSnapshot = { cookie: '', version: 0, accountVersion: 0 }
  let inFlight: { snapshot: QQSessionSnapshot; task: Promise<QQRefreshResult> } | undefined
  let lastRenewedAt: number | undefined
  let retryAt = 0
  let lastFailure: 'rejected' | 'unknown' | undefined
  let pendingRotation: string | undefined

  const observe = (): QQSessionSnapshot => {
    const value = dependencies.getCookie()
    const loginSource = value ? dependencies.getLoginSource?.() : undefined
    if (value !== raw || current.loginSource !== loginSource) {
      raw = value
      const cookie = normalizeQQCookie(value)
      current = {
        cookie,
        version: current.version + 1,
        accountVersion: current.accountVersion + (cookie === pendingRotation ? 0 : 1),
        ...(loginSource ? { loginSource } : {}),
      }
      retryAt = 0
      lastFailure = undefined
      lastRenewedAt = undefined
    }
    return current
  }

  const isCurrent = (snapshot: QQSessionSnapshot) => observe() === snapshot
  const skipped = (reason: string): QQRefreshResult => ({ success: false, skipped: true, reason })
  const report = (
    snapshot: QQSessionSnapshot,
    status: QQSessionStatus,
    profile?: Profile,
    previousCookie?: string
  ) => {
    if (isCurrent(snapshot)) dependencies.setStatus(snapshot, status, profile, previousCookie)
  }

  const run = (trigger: QQCheckTrigger, snapshot = observe(), initialProfile?: Profile): Promise<QQRefreshResult> => {
    if (!isCurrent(snapshot)) return Promise.resolve(skipped('stale'))
    if (inFlight?.snapshot === snapshot) {
      return inFlight.task
    }
    const credential = parseQQCookieCredential(snapshot.cookie)
    const canRenew = Boolean(
      credential &&
        !credential.identityConflict &&
        (credential.webRefresh || credential.kind === 'phone')
    )
    const due =
      canRenew &&
      now() >= retryAt &&
      (retryAt > 0 || qqRenewalDue(snapshot.cookie, now(), lastRenewedAt))
    const autoWebCheck =
      credential?.webRefresh &&
      (trigger === 'startup' || trigger === 'foreground' || trigger === 'hourly')
    // A no-op automatic check must not consume a simultaneous explicit validation.
    if (!due && (autoWebCheck || trigger === 'foreground' || trigger === 'hourly')) {
      return Promise.resolve(skipped('not_due'))
    }

    const task = Promise.resolve()
      .then(async (): Promise<QQRefreshResult> => {
        if (!isCurrent(snapshot)) return skipped('stale')
        if (!snapshot.cookie) {
          report(snapshot, 'loggedOut')
          return skipped('no_cookie')
        }
        const { musicid, musickey, skey } = readQQCookie(snapshot.cookie)
        if (!musicid || (!musickey && !skey)) {
          report(snapshot, 'incomplete')
          return skipped('incomplete')
        }

        if (trigger === 'manual' && !canRenew) return skipped('no_refresh_key')
        if (!autoWebCheck) report(snapshot, 'checking')

        const verify = async (
          cookie: string,
          mode: 'profile' | 'renewed-key' = 'profile'
        ): Promise<{ status: 'valid'; profile: Profile } | { status: 'expired' | 'error' }> => {
          try {
            return { status: 'valid', profile: await dependencies.verify(cookie, mode) }
          } catch (error) {
            return { status: error instanceof QQAuthenticationError ? 'expired' : 'error' }
          }
        }

        let checked = initialProfile ? { status: 'valid' as const, profile: initialProfile } :
          !due && trigger !== 'manual' ? await verify(snapshot.cookie) : undefined
        if (!isCurrent(snapshot)) return skipped('stale')
        const forced = trigger === 'manual' || checked?.status === 'expired'
        let renewed: QQRenewal | undefined
        if (credential && canRenew && now() >= retryAt && (due || forced)) {
          try {
            renewed = await dependencies.renew(snapshot.cookie, credential.kind)
          } catch {
            renewed = { result: 'unknown' }
          }
          if (!isCurrent(snapshot)) return skipped('stale')
          if (renewed.result === 'ok') {
            const next = normalizeQQCookie(renewed.cookie)
            if (readQQCookie(next).musicid !== credential.musicid) {
              renewed = { result: 'unknown' }
            } else {
              const result = await verify(next, 'renewed-key')
              if (!isCurrent(snapshot)) return skipped('stale')
              if (result.status !== 'expired') {
                const rotated = next !== snapshot.cookie
                if (rotated) {
                  pendingRotation = next
                  try {
                    dependencies.writeCookie(next)
                    observe()
                  } finally {
                    pendingRotation = undefined
                  }
                }
                const committed = observe()
                if (committed.accountVersion !== snapshot.accountVersion) return skipped('stale')
                lastRenewedAt = now()
                retryAt = 0
                lastFailure = undefined
                report(
                  committed,
                  result.status,
                  result.status === 'valid' ? result.profile : undefined,
                  result.status === 'error' ? snapshot.cookie : undefined
                )
                return { success: true, rotated, version: committed.version }
              }
              renewed = { result: 'rejected' }
            }
          }
          retryAt = now() + QQ_RETRY_BACKOFF
          lastFailure = renewed.result === 'rejected' ? 'rejected' : 'unknown'
        }

        if (autoWebCheck && renewed?.result === 'unknown') return skipped('unknown')
        checked ??= await verify(
          snapshot.cookie,
          autoWebCheck && renewed?.result === 'rejected' ? 'renewed-key' : 'profile'
        )
        if (autoWebCheck && checked.status === 'error') return skipped('unknown')
        if (!isCurrent(snapshot)) return skipped('stale')
        const status =
          checked.status === 'expired' && canRenew && lastFailure !== 'rejected'
            ? 'error'
            : checked.status
        report(snapshot, status, checked.status === 'valid' ? checked.profile : undefined)
        return {
          success: false,
          reason: renewed?.result || (status === 'valid' ? 'not_due' : status),
        }
      })
      .then((result) => {
        dependencies.onCheckResult?.(trigger, snapshot, current, result)
        return result
      })
      .finally(() => {
        if (inFlight?.task === task) inFlight = undefined
      })
    inFlight = { snapshot, task }
    return task
  }

  return { observe, isCurrent, run }
}
