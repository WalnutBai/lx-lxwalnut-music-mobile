export type PlayDetailProfileKey = 'v1_portrait' | 'v1_landscape' | 'v2_portrait' | 'v2_landscape'

const createProfile = (lrcFontSize: number, coverSize: number): LX.PlayDetailProfile => ({
  playbackRate: 1,
  lyricProgressEnabled: true,
  lrcFontSize,
  lyricAlign: 'center',
  miniLyricFontSize: 130,
  miniLyricAlign: 'center',
  coverSize,
  coverRadius: 16,
  coverSpin: true,
  showPlayerOnLyric: true,
  showSource: true,
  showQuality: true,
  showAlbumName: true,
})

export const createDefaultPlayDetailProfiles = (): LX.PlayDetailProfiles => ({
  v1_portrait: createProfile(200, 100),
  v1_landscape: createProfile(220, 100),
  v2_portrait: createProfile(250, 150),
  v2_landscape: createProfile(220, 100),
})

let activeProfile: { key: PlayDetailProfileKey; landscape: boolean; owner: string } | null = null
let syncingProfile = false

export const beginPlayDetailProfileSync = () => {
  syncingProfile = true
}

export const endPlayDetailProfileSync = () => {
  syncingProfile = false
}

export const getPlayDetailProfileKey = (
  style: LX.AppSetting['playDetail.style.newUI'],
  landscape: boolean
): PlayDetailProfileKey => {
  const version = style === 'v1' || style === false ? 'v1' : 'v2'
  return `${version}_${landscape ? 'landscape' : 'portrait'}`
}

const getPlayDetailProfiles = (
  profiles?: Partial<LX.PlayDetailProfiles>
): LX.PlayDetailProfiles => {
  const defaults = createDefaultPlayDetailProfiles()
  return {
    v1_portrait: { ...defaults.v1_portrait, ...profiles?.v1_portrait },
    v1_landscape: { ...defaults.v1_landscape, ...profiles?.v1_landscape },
    v2_portrait: { ...defaults.v2_portrait, ...profiles?.v2_portrait },
    v2_landscape: { ...defaults.v2_landscape, ...profiles?.v2_landscape },
  }
}

// The displayed settings are shadows of each player profile. Keep one mapping for
// activation, editing, and preserving device-local WebDAV ignore fields.
const profileSettingFields = (landscape: boolean): Partial<Record<keyof LX.AppSetting, keyof LX.PlayDetailProfile>> => ({
  'player.playbackRate': 'playbackRate',
  'playDetail.isShowLyricProgressSetting': 'lyricProgressEnabled',
  [landscape ? 'playDetail.horizontal.style.lrcFontSize' : 'playDetail.vertical.style.lrcFontSize']: 'lrcFontSize',
  'playDetail.style.align': 'lyricAlign',
  'playDetail.style.miniLyricFontSize': 'miniLyricFontSize',
  'playDetail.style.miniLyricAlign': 'miniLyricAlign',
  'playDetail.style.coverSize': 'coverSize',
  'playDetail.style.coverRadius': 'coverRadius',
  'playDetail.isCoverSpin': 'coverSpin',
  'playDetail.isShowPlayerOnLyric': 'showPlayerOnLyric',
  'playDetail.isShowSource': 'showSource',
  'playDetail.isShowQuality': 'showQuality',
  'playDetail.isShowAlbumName': 'showAlbumName',
})
export const playDetailProfileShadowKeys = new Set([...Object.keys(profileSettingFields(false)), ...Object.keys(profileSettingFields(true))])
export const devicePlayDetailProfileKeys = new Set(['playDetail.vertical.style.lrcFontSize', 'playDetail.horizontal.style.lrcFontSize',
  'playDetail.style.miniLyricFontSize', 'playDetail.style.coverSize', 'player.playbackRate'])

// An absent (or nonselected) cloud field is not a deletion of the other device's
// ignored value. Passing no previous profile gives the comparison projection.
export const preserveIgnoredProfileFields = (source: unknown, previous: unknown, ignored: readonly string[]) => {
  if (!ignored.some(key => playDetailProfileShadowKeys.has(key))) return source
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value)
  if (!record(source)) return source
  const result = { ...source }
  for (const key of ['v1_portrait', 'v1_landscape', 'v2_portrait', 'v2_landscape'] as const) {
    const fields = profileSettingFields(key.endsWith('_landscape'))
    const excluded = ignored.map(name => fields[name as keyof LX.AppSetting]).filter((field): field is keyof LX.PlayDetailProfile => field !== undefined)
    if (!excluded.length) continue
    const selected = source[key]
    const saved = record(previous) && record(previous[key]) ? previous[key] : undefined
    if (!record(selected) && !excluded.some(field => saved && Object.prototype.hasOwnProperty.call(saved, field))) continue
    const next = record(selected) ? { ...selected } : {}
    for (const field of excluded) {
      if (saved && Object.prototype.hasOwnProperty.call(saved, field)) next[field] = saved[field]
      else delete next[field]
    }
    if (Object.keys(next).length) result[key] = next
    else delete result[key]
  }
  return result
}

export const getPlayDetailProfileSettings = (
  style: LX.AppSetting['playDetail.style.newUI'],
  landscape: boolean,
  profiles: Partial<LX.PlayDetailProfiles> | undefined,
) => {
  const key = getPlayDetailProfileKey(style, landscape)
  const profile = getPlayDetailProfiles(profiles)[key]
  return {
    key,
    profile,
    settings: Object.fromEntries(Object.entries(profileSettingFields(landscape))
      .map(([key, field]) => [key, profile[field]])) as Partial<LX.AppSetting>,
  }
}

export const activatePlayDetailProfile = (
  style: LX.AppSetting['playDetail.style.newUI'],
  landscape: boolean,
  profiles: Partial<LX.PlayDetailProfiles> | undefined,
  owner: string
) => {
  const activation = getPlayDetailProfileSettings(style, landscape, profiles)
  activeProfile = { key: activation.key, landscape, owner }
  return activation
}

export const deactivatePlayDetailProfile = (owner: string) => {
  if (activeProfile?.owner !== owner) return
  activeProfile = null
}

export const withGlobalPlayDetailProfileUpdate = (
  setting: Partial<LX.AppSetting>,
  profiles: LX.PlayDetailProfiles
): Partial<LX.AppSetting> => {
  if (activeProfile) return setting

  const profilePatch: Partial<LX.PlayDetailProfile> = {}
  if (setting['playDetail.isShowQuality'] !== undefined) {
    profilePatch.showQuality = setting['playDetail.isShowQuality']
  }
  if (setting['playDetail.isShowSource'] !== undefined) {
    profilePatch.showSource = setting['playDetail.isShowSource']
  }
  if (setting['playDetail.isShowAlbumName'] !== undefined) {
    profilePatch.showAlbumName = setting['playDetail.isShowAlbumName']
  }
  if (setting['playDetail.isCoverSpin'] !== undefined) {
    profilePatch.coverSpin = setting['playDetail.isCoverSpin']
  }
  if (!Object.keys(profilePatch).length) return setting

  const normalizedProfiles = getPlayDetailProfiles(profiles)
  const nextProfiles: LX.PlayDetailProfiles = { ...normalizedProfiles }
  for (const key of Object.keys(nextProfiles) as PlayDetailProfileKey[]) {
    nextProfiles[key] = { ...nextProfiles[key], ...profilePatch }
  }
  return { ...setting, 'playDetail.profiles': nextProfiles }
}

export const withActivePlayDetailProfileUpdate = (
  setting: Partial<LX.AppSetting>,
  profiles: LX.PlayDetailProfiles
): Partial<LX.AppSetting> => {
  if (!activeProfile || syncingProfile) return setting

  const profilePatch = Object.fromEntries(Object.entries(profileSettingFields(activeProfile.landscape))
    .filter(([key]) => setting[key as keyof LX.AppSetting] !== undefined)
    .map(([key, field]) => [field, setting[key as keyof LX.AppSetting]])) as Partial<LX.PlayDetailProfile>
  if (!Object.keys(profilePatch).length) return setting
  const normalizedProfiles = getPlayDetailProfiles(profiles)
  return {
    ...setting,
    'playDetail.profiles': {
      ...normalizedProfiles,
      [activeProfile.key]: {
        ...normalizedProfiles[activeProfile.key],
        ...profilePatch,
      },
    },
  }
}
