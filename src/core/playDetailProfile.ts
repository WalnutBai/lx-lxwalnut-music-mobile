export type PlayDetailProfileKey =
  | 'v1_portrait'
  | 'v1_landscape'
  | 'v2_portrait'
  | 'v2_landscape'

const DEFAULT_BG_PIC_OPACITY = 60
const DEFAULT_BG_BLUR = 20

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
  bgFollowGlobal: true,
  bgPicOpacity: DEFAULT_BG_PIC_OPACITY,
  bgBlur: DEFAULT_BG_BLUR,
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

export const getPlayDetailProfiles = (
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

export const activatePlayDetailProfile = (
  style: LX.AppSetting['playDetail.style.newUI'],
  landscape: boolean,
  profiles: Partial<LX.PlayDetailProfiles> | undefined,
  owner: string
) => {
  const key = getPlayDetailProfileKey(style, landscape)
  const normalizedProfiles = getPlayDetailProfiles(profiles)
  const profile = normalizedProfiles[key]
  activeProfile = { key, landscape, owner }
  return {
    key,
    profile,
    settings: {
      'player.playbackRate': profile.playbackRate,
      'playDetail.isShowLyricProgressSetting': profile.lyricProgressEnabled,
      [landscape
        ? 'playDetail.horizontal.style.lrcFontSize'
        : 'playDetail.vertical.style.lrcFontSize']: profile.lrcFontSize,
      'playDetail.style.align': profile.lyricAlign,
      'playDetail.style.miniLyricFontSize': profile.miniLyricFontSize,
      'playDetail.style.miniLyricAlign': profile.miniLyricAlign,
      'playDetail.style.coverSize': profile.coverSize,
      'playDetail.style.coverRadius': profile.coverRadius,
      'playDetail.isCoverSpin': profile.coverSpin,
      'playDetail.isShowPlayerOnLyric': profile.showPlayerOnLyric,
      'playDetail.isShowSource': profile.showSource,
      'playDetail.isShowQuality': profile.showQuality,
      'playDetail.isShowAlbumName': profile.showAlbumName,
      'playDetail.bgFollowGlobal': profile.bgFollowGlobal,
      'playDetail.bgPicOpacity': profile.bgPicOpacity,
      'playDetail.bgBlur': profile.bgBlur,
    } as Partial<LX.AppSetting>,
  }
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

  const profilePatch: Partial<LX.PlayDetailProfile> = {}
  if (setting['player.playbackRate'] !== undefined) {
    profilePatch.playbackRate = setting['player.playbackRate']
  }
  if (setting['playDetail.isShowLyricProgressSetting'] !== undefined) {
    profilePatch.lyricProgressEnabled = setting['playDetail.isShowLyricProgressSetting']
  }

  const lrcFontSizeKey = activeProfile.landscape
    ? 'playDetail.horizontal.style.lrcFontSize'
    : 'playDetail.vertical.style.lrcFontSize'
  if (setting[lrcFontSizeKey] !== undefined) profilePatch.lrcFontSize = setting[lrcFontSizeKey]
  if (setting['playDetail.style.align'] !== undefined) {
    profilePatch.lyricAlign = setting['playDetail.style.align']
  }
  if (setting['playDetail.style.miniLyricFontSize'] !== undefined) {
    profilePatch.miniLyricFontSize = setting['playDetail.style.miniLyricFontSize']
  }
  if (setting['playDetail.style.miniLyricAlign'] !== undefined) {
    profilePatch.miniLyricAlign = setting['playDetail.style.miniLyricAlign']
  }
  if (setting['playDetail.style.coverSize'] !== undefined) {
    profilePatch.coverSize = setting['playDetail.style.coverSize']
  }
  if (setting['playDetail.style.coverRadius'] !== undefined) {
    profilePatch.coverRadius = setting['playDetail.style.coverRadius']
  }
  if (setting['playDetail.isCoverSpin'] !== undefined) {
    profilePatch.coverSpin = setting['playDetail.isCoverSpin']
  }
  if (setting['playDetail.isShowPlayerOnLyric'] !== undefined) {
    profilePatch.showPlayerOnLyric = setting['playDetail.isShowPlayerOnLyric']
  }
  if (setting['playDetail.isShowSource'] !== undefined) {
    profilePatch.showSource = setting['playDetail.isShowSource']
  }
  if (setting['playDetail.isShowQuality'] !== undefined) {
    profilePatch.showQuality = setting['playDetail.isShowQuality']
  }
  if (setting['playDetail.isShowAlbumName'] !== undefined) {
    profilePatch.showAlbumName = setting['playDetail.isShowAlbumName']
  }
  if (setting['playDetail.bgFollowGlobal'] !== undefined) {
    profilePatch.bgFollowGlobal = setting['playDetail.bgFollowGlobal']
  }
  if (setting['playDetail.bgPicOpacity'] !== undefined) {
    profilePatch.bgPicOpacity = setting['playDetail.bgPicOpacity']
  }
  if (setting['playDetail.bgBlur'] !== undefined) {
    profilePatch.bgBlur = setting['playDetail.bgBlur']
  }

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
