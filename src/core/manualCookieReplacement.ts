export type ManualCookieResult = 'saved' | 'unchanged' | 'invalid' | 'unavailable' | 'stale'

type ManualCookieOptions<Profile> = {
  verify: () => Promise<Profile>
  isInvalid: (error: unknown) => boolean
  isCurrent: () => boolean
  commit: (profile: Profile) => void
}

export const createManualCookieReplacement = <Platform extends string>() => {
  const pending = new Map<Platform, { cookie: string }>()

  const cancel = (platform: Platform) => { pending.delete(platform) }
  const begin = <Profile>(
    platform: Platform,
    cookie: string,
    options: ManualCookieOptions<Profile>
  ): Promise<ManualCookieResult> | undefined => {
    if (pending.get(platform)?.cookie === cookie) return
    const entry = { cookie }
    pending.set(platform, entry)
    const isCurrent = () => pending.get(platform) === entry && options.isCurrent()

    return (async () => {
      let profile
      try {
        profile = await options.verify()
      } catch (error) {
        return !isCurrent() ? 'stale' : options.isInvalid(error) ? 'invalid' : 'unavailable'
      }
      if (!isCurrent()) return 'stale'
      options.commit(profile)
      return 'saved'
    })().finally(() => {
      if (pending.get(platform) === entry) cancel(platform)
    })
  }

  return { begin, cancel, isPending: (platform: Platform) => pending.has(platform) }
}
