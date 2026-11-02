import { useHorizontalMode } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import {
  createDefaultPlayDetailProfiles,
  getPlayDetailProfileKey,
  type PlayDetailProfileKey,
} from '@/core/playDetailProfile'

const FLAT_KEY_TO_PROFILE_FIELD = {
  'player.playbackRate': 'playbackRate',
  'playDetail.isShowLyricProgressSetting': 'lyricProgressEnabled',
  'playDetail.horizontal.style.lrcFontSize': 'lrcFontSize',
  'playDetail.vertical.style.lrcFontSize': 'lrcFontSize',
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
  'playDetail.bgFollowGlobal': 'bgFollowGlobal',
  'playDetail.bgPicOpacity': 'bgPicOpacity',
  'playDetail.bgBlur': 'bgBlur',
} as const satisfies Partial<Record<keyof LX.AppSetting, keyof LX.PlayDetailProfile>>

export type PlayDetailProfileFlatKey = keyof typeof FLAT_KEY_TO_PROFILE_FIELD

const defaultProfiles = createDefaultPlayDetailProfiles()

export const usePlayDetailProfileValue = <T extends PlayDetailProfileFlatKey>(
  flatKey: T
): LX.AppSetting[T] => {
  const style = useSettingValue('playDetail.style.newUI')
  const landscape = useHorizontalMode()
  const profiles = useSettingValue('playDetail.profiles')

  const profileKey: PlayDetailProfileKey = getPlayDetailProfileKey(style, landscape)
  const field = FLAT_KEY_TO_PROFILE_FIELD[flatKey]
  const stored = profiles?.[profileKey] as Partial<LX.PlayDetailProfile> | undefined
  const value = stored?.[field] ?? defaultProfiles[profileKey][field]
  return value as LX.AppSetting[T]
}
