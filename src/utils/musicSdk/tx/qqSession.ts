import {
  normalizeQQCookie,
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
export type QQVerification<Profile> = { status: 'valid'; profile: Profile } | { status: 'expired' | 'error' }
export type QQRenewalSync<Profile> = {
  conflict?: boolean
  adoptedProfile?: Profile
  checked?: QQVerification<Profile>
  deferredUpload?: boolean
  remoteHash?: string
  finish?: () => void
  sameTarget?: () => boolean
  publish: (cookie: string, profile: Profile | undefined, isCurrent: () => boolean, fresh?: boolean) => void
}
export type QQCommitRotation = (cookie: string, sameAccount: boolean, apply: () => void) => void


export const createQQSession = <Profile>(dependencies: {
  getCookie: () => string
  getLoginSource?: () => QQSessionSnapshot['loginSource']
  writeCookie: (cookie: string, sharedPublication?: boolean, observedRemote?: string, targetChanged?: boolean) => void
  verify: (cookie: string, mode: 'profile' | 'renewed-key') => Promise<Profile>
  renew: (cookie: string, kind: QQLoginKind) => Promise<QQRenewal>
  beforeRenew?: (snapshot: QQSessionSnapshot, isCurrent: () => boolean,
    commit: QQCommitRotation, checked?: QQVerification<Profile>) => Promise<QQRenewalSync<Profile> | undefined>
  setStatus: (
    snapshot: QQSessionSnapshot,
    status: QQSessionStatus,
    profile?: Profile,
    previousCookie?: string,
    sharedPublication?: boolean,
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
  let pausedForce: { accountVersion: number; cookie: string; trigger: 'manual' | 'authFailure' } | undefined
  let pendingPublication: { cookie: string; publish: QQRenewalSync<Profile>['publish'] } | undefined

  const observe = (): QQSessionSnapshot => {
    const value = dependencies.getCookie()
    const loginSource = value ? dependencies.getLoginSource?.() : undefined
    if (value !== raw || current.loginSource !== loginSource) {
      raw = value
      const cookie = normalizeQQCookie(value)
      pendingPublication = undefined
      current = {
        cookie,
        version: current.version + 1,
        accountVersion: current.accountVersion + (cookie === pendingRotation ? 0 : 1),
        ...(loginSource ? { loginSource } : {}),
      }
      if (pausedForce && pausedForce.accountVersion !== current.accountVersion) pausedForce = undefined
      retryAt = 0
      lastFailure = undefined
      lastRenewedAt = undefined
    }
    return current
  }

  const isCurrent = (snapshot: QQSessionSnapshot) => observe() === snapshot
  const rotateExternal = (cookie: string, apply: () => void) => {
    const previous = observe()
    pendingRotation = cookie
    try {
      apply()
      const next = observe()
      if (inFlight?.snapshot === previous) inFlight.snapshot = next
    } finally { pendingRotation = undefined }
  }
  const skipped = (reason: string): QQRefreshResult => ({ success: false, skipped: true, reason })
  const report = (
    snapshot: QQSessionSnapshot,
    status: QQSessionStatus,
    profile?: Profile,
    previousCookie?: string,
    sharedPublication = false,
  ) => {
    if (!isCurrent(snapshot)) return
    const pending = status === 'valid' && pendingPublication?.cookie === snapshot.cookie ? pendingPublication : undefined
    dependencies.setStatus(snapshot, status, profile, previousCookie, sharedPublication || !!pending)
    if (pending && isCurrent(snapshot)) {
      pendingPublication = undefined
      try { pending.publish(snapshot.cookie, profile, () => isCurrent(snapshot), true) } catch { /* login remains local */ }
    }
  }

  const getRenewalPolicy = (snapshot: QQSessionSnapshot) => {
    const parsed = readQQCookie(snapshot.cookie)
    const canRenew = !!(parsed.musicid && parsed.musickey) && !parsed.identityConflict && (parsed.webRefresh || parsed.kind === 'phone')
    return { parsed, canRenew,
      due: canRenew && now() >= retryAt && (retryAt > 0 || qqRenewalDue(snapshot.cookie, now(), lastRenewedAt, parsed)) }
  }

  const run = (trigger: QQCheckTrigger, snapshot = observe(), resolved?: { checked: QQVerification<Profile>; sync?: QQRenewalSync<Profile>; forceRenewal?: boolean }): Promise<QQRefreshResult> => {
    if (!isCurrent(snapshot)) { resolved?.sync?.finish?.(); return Promise.resolve(skipped('stale')) }
    if (inFlight?.snapshot === snapshot) { resolved?.sync?.finish?.(); return inFlight.task }
    const initial = getRenewalPolicy(snapshot)
    const autoWebCheck = initial.canRenew && initial.parsed.webRefresh &&
      (trigger === 'startup' || trigger === 'foreground' || trigger === 'hourly')
    if (!initial.due && !pendingPublication && (autoWebCheck || trigger === 'foreground' || trigger === 'hourly'))
      return Promise.resolve(skipped('not_due'))

    let sync = resolved?.sync
    const task = Promise.resolve()
      .then(async (): Promise<QQRefreshResult> => {
        let active = snapshot
        let policy = initial
        const stillActive = () => isCurrent(active)
        const sameAccount = () => observe().accountVersion === snapshot.accountVersion
        const adoptActive = () => {
          if (!sameAccount()) return false
          const previous = active
          active = observe()
          if (inFlight?.snapshot === previous) inFlight.snapshot = active
          return true
        }
        if (!stillActive()) return skipped('stale')
        if (!active.cookie) { report(active, 'loggedOut'); return skipped('no_cookie') }
        const { musicid, musickey, skey } = policy.parsed
        if (!musicid || (!musickey && !skey)) { report(active, 'incomplete'); return skipped('incomplete') }
        if (trigger === 'manual' && !policy.canRenew) return skipped('no_refresh_key')
        if (!autoWebCheck) report(active, 'checking')
        if (resolved) pendingPublication = undefined

        const verify = async (cookie: string, mode: 'profile' | 'renewed-key' = 'profile'): Promise<QQVerification<Profile>> => {
          try { return { status: 'valid', profile: await dependencies.verify(cookie, mode) } }
          catch (error) { return { status: error instanceof QQAuthenticationError ? 'expired' : 'error' } }
        }
        // Only the synchronous commit belongs to this rotation, never the candidate's asynchronous verification.
        const commit: QQCommitRotation = (cookie, sameAccount, apply) => {
          if (!adoptActive()) return
          const previous = active
          pendingRotation = sameAccount ? cookie : undefined
          try {
            apply()
            active = observe()
            if (inFlight?.snapshot === previous) inFlight.snapshot = active
          } finally { pendingRotation = undefined }
        }
        const cloudSuccess = () => ({ success: true, rotated: true, reason: 'cloud', version: active.version })
        const publish = (cookie: string, profile?: Profile) => {
          const committed = active
          try { sync?.publish(cookie, profile, () => isCurrent(committed)) } catch { /* login remains local */ }
        }

        let checked = resolved?.checked ?? ((!policy.due || pendingPublication) && trigger !== 'manual' ? await verify(active.cookie) : undefined)
        if (!stillActive()) return skipped('stale')
        const shouldRenew = policy.canRenew && now() >= retryAt &&
          (policy.due || trigger === 'manual' || checked?.status === 'expired' || resolved?.forceRenewal)
        let adopted = false
        if (shouldRenew && policy.parsed.webRefresh && active.loginSource !== 'native' && !sync && dependencies.beforeRenew) {
          try { sync = await dependencies.beforeRenew(active, sameAccount, commit, checked) }
          catch { /* An unavailable cloud does not block local renewal. */ }
          if (!adoptActive()) return skipped('stale')
          checked ??= sync?.checked
          if (sync?.conflict) {
            if (trigger === 'manual' || checked?.status === 'expired')
              pausedForce = { accountVersion: active.accountVersion, cookie: active.cookie, trigger: trigger === 'manual' ? 'manual' : 'authFailure' }
            dependencies.setStatus(active, checked?.status === 'valid' ? 'valid' : 'error', checked?.status === 'valid' ? checked.profile : undefined, undefined, true)
            return skipped('conflict')
          }
          adopted = active.cookie !== snapshot.cookie
          if (adopted) {
            policy = getRenewalPolicy(active)
            checked = sync?.adoptedProfile ? { status: 'valid', profile: sync.adoptedProfile } : undefined
            if (trigger !== 'manual' && !policy.due) {
              if (sync?.deferredUpload) publish(active.cookie, sync.adoptedProfile)
              return cloudSuccess()
            }
          }
        }

        let renewed: QQRenewal | undefined
        if (shouldRenew) {
          try { renewed = await dependencies.renew(active.cookie, policy.parsed.kind) }
          catch { renewed = { result: 'unknown' } }
          if (!stillActive()) return skipped('stale')
          if (renewed.result === 'ok') {
            const parsed = readQQCookie(renewed.cookie)
            if (parsed.musicid !== policy.parsed.musicid || parsed.kind !== policy.parsed.kind) renewed = { result: 'unknown' }
            else {
              const next = parsed.toCookie()
              const result = await verify(next, 'renewed-key')
              if (!stillActive()) return skipped('stale')
              if (result.status !== 'expired') {
                const before = active.cookie
                const rotated = next !== before
                if (rotated) commit(next, true, () => dependencies.writeCookie(next, !!sync, sync?.sameTarget?.() === false ? undefined : sync?.remoteHash, sync?.sameTarget?.() === false))
                if (!stillActive() || active.accountVersion !== snapshot.accountVersion) return skipped('stale')
                lastRenewedAt = now()
                retryAt = 0
                lastFailure = undefined
                const shouldPublish = !!sync && (rotated || !!sync.deferredUpload)
                if (shouldPublish && result.status === 'valid') pendingPublication = undefined
                if (shouldPublish && result.status === 'error') pendingPublication = { cookie: next, publish: sync!.publish }
                report(active, result.status, result.status === 'valid' ? result.profile : undefined,
                  result.status === 'error' ? before : undefined, shouldPublish)
                if (shouldPublish && result.status === 'valid') publish(next, result.profile)
                return { success: true, rotated: rotated || adopted, version: active.version }
              }
              renewed = { result: 'rejected' }
            }
          }
          retryAt = now() + QQ_RETRY_BACKOFF
          lastFailure = renewed.result === 'rejected' ? 'rejected' : 'unknown'
        }

        // Unknown automatic renewal replies leave the prior login alone; do not trigger a second request.
        const unknown = autoWebCheck && renewed?.result === 'unknown' && !adopted
        if (!unknown) checked ??= await verify(active.cookie, autoWebCheck && renewed?.result === 'rejected' ? 'renewed-key' : 'profile')
        if (!checked || unknown || (autoWebCheck && checked.status === 'error' && !adopted)) {
          if (sync?.deferredUpload && stillActive()) publish(active.cookie)
          return skipped('unknown')
        }
        if (!stillActive()) return skipped('stale')
        const status = checked.status === 'expired' && policy.canRenew && lastFailure !== 'rejected' ? 'error' : checked.status
        const deferred = !!sync?.deferredUpload && checked.status !== 'expired'
        report(active, status, checked.status === 'valid' ? checked.profile : undefined, undefined, deferred)
        if (deferred) publish(active.cookie, checked.status === 'valid' ? checked.profile : undefined)
        if (adopted && checked.status === 'valid') return cloudSuccess()
        return { success: false, reason: renewed?.result || (status === 'valid' ? 'not_due' : status) }
      })
      .then(result => {
        dependencies.onCheckResult?.(trigger, snapshot, current, result)
        return result
      })
      .finally(() => {
        sync?.finish?.()
        if (inFlight?.task === task) inFlight = undefined
      })
    inFlight = { snapshot, task }
    return task
  }

  const resume = (snapshot: QQSessionSnapshot, checked: QQVerification<Profile>, sync?: QQRenewalSync<Profile>) => {
    const paused = pausedForce
    pausedForce = undefined
    const force = paused && paused.accountVersion === snapshot.accountVersion && (paused.trigger === 'manual' || paused.cookie === snapshot.cookie)
    return run(force && paused ? paused.trigger : 'verify', snapshot, { checked, sync, forceRenewal: !!force })
  }
  return { observe, isCurrent, run, rotateExternal, resume }
}
