export type PlayDetailProfileKey =
  | 'v1_portrait'
  | 'v1_landscape'
  | 'v2_portrait'
  | 'v2_landscape'

/**
 * 播放详情页背景调节的默认值。
 * 必须与 `config/defaultSetting.ts` 里的 `theme.picOpacity` / `theme.blur` 保持一致：
 * 老用户升级后 `bgFollowGlobal` 为 true（背景走全局值），观感零变化；
 * 用户第一次关掉「跟随全局」时，滑块也从这两个值起步，与刚看到的全局背景衔接。
 *
 * ⚠️ `bgPicOpacity` 值域是 **0–100**（每档 1 = 1%），消费点按 `值 / 100` 换算。
 * 2026-09-19 曾短暂收窄为 0–20（默认 12），同日回退到本档；被那次折算改过的设备
 * 由 `config/setting.ts` 的 `initSetting` 反向还原（判定 `version === '2.1'`）。
 *
 * ⚠️ `bgBlur` 值域是 **0–20**（每档 1），与全局 `theme.blur` 同域；
 * 2026-09-19 由 0–10 扩档，值直接作 `blurRadius` 消费、无换算。
 */
const DEFAULT_BG_PIC_OPACITY = 60
const DEFAULT_BG_BLUR = 5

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

/**
 * 四套档案的默认值。`coverSize` 单位是百分比（50–150，消费点按 `值 / 100` 换算）；
 * `lrcFontSize` 直接作字号消费（设置面板滑块 100–300）。
 *
 * ⚠️ 2026-09-20：竖屏新UI（`v2_portrait`）的两个尺寸默认值按用户要求调大
 * —— 歌词字体大小 200 → 250、封面显示大小 100 → 150，**只动这一套**；
 * v1 竖屏与横屏两套维持原值（200/220、封面 100）。
 * 存量设备的对应值由 `config/setting.ts` 的 `initSetting` 迁移
 * （`compareVer(version,'2.4') < 0` 且值仍等于旧默认才改写）。
 */
export const createDefaultPlayDetailProfiles = (): LX.PlayDetailProfiles => ({
  v1_portrait: createProfile(200, 100),
  v1_landscape: createProfile(220, 100),
  v2_portrait: createProfile(250, 150),
  v2_landscape: createProfile(220, 100),
})

/**
 * 当前生效的播放详情页档案。
 * owner 是「拥有」它的播放详情页实例 componentId：栈里可能同时存在多个播放详情页实例
 * （播放详情页 → 歌手页 → 歌手页的悬浮播放条再推一个），
 * 而 RNN 的 appear / disappear 事件是跨实例投递的，到达顺序不保证，
 * 没有归属校验就会出现「A 被盖住」把刚激活的 B 清掉。
 */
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
      // 播放详情页背景的不透明度 / 模糊度：与上面几项同属「四套独立配置」，
      // 但只在 playDetail.bgStyle === 'global' 分支被 PageContent 消费
      // （模糊渐变分支独立，不受这两个值影响）。
      'playDetail.bgFollowGlobal': profile.bgFollowGlobal,
      'playDetail.bgPicOpacity': profile.bgPicOpacity,
      'playDetail.bgBlur': profile.bgBlur,
    } as Partial<LX.AppSetting>,
  }
}

/**
 * 离开播放详情页（被 pop 或被上层页面盖住）时清除「当前活跃档案」。
 * 必须调用：activeProfile 是模块级全局，一旦置上就再也不会失效，
 * 于是「设置 → 播放器布局」等不在播放详情页里的入口，也会被
 * withActivePlayDetailProfileUpdate 误写进最后一次进入时的那个方向档案，
 * 悄悄污染一个和用户当前操作无关的档案。
 *
 * @param owner 调用方（播放详情页实例）的 componentId，只有它拥有当前档案时才会清除，
 *              避免多个实例的 appear / disappear 事件乱序时互相清掉
 */
export const deactivatePlayDetailProfile = (owner: string) => {
  if (activeProfile?.owner !== owner) return
  activeProfile = null
}

/**
 * 播放详情页「不可见」时对档案字段的改动要写成全局（四个档案一起改）。
 *
 * 原因：「设置 → 播放器布局」里的显示音质 / 显示来源 / 封面旋转在 UI 上是全局开关，
 * 但对应字段存在各方向档案里。若只改扁平值，下次 activatePlayDetailProfile
 * 会按档案把它覆盖回去，表现为「设置里改了、进播放详情页又变回去」。
 *
 * 与 withActivePlayDetailProfileUpdate 互斥：播放详情页可见（activeProfile 非空）时
 * 放行，交给它按当前方向档案处理（播放详情页内的开关本就应该是分方向的）。
 */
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
