import { useHorizontalMode } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import {
  createDefaultPlayDetailProfiles,
  getPlayDetailProfileKey,
  type PlayDetailProfileKey,
} from '@/core/playDetailProfile'

/**
 * 受「播放详情页四套独立配置」控制的扁平设置键 → 档案字段的映射。
 * 两侧字段一一对应且类型完全一致（见 `types/app_setting.d.ts` 的 `PlayDetailProfile`）。
 */
const FLAT_KEY_TO_PROFILE_FIELD = {
  'player.playbackRate': 'playbackRate',
  'playDetail.isShowLyricProgressSetting': 'lyricProgressEnabled',
  // 档案里 lrcFontSize 是单值（档案本身已按方向拆分），两个方向的扁平键都映射到它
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

/**
 * 读取播放详情页里受「四套独立配置」控制的设置。
 *
 * **这些字段必须用本 hook，不要用 `useSettingValue`。**
 * 扁平设置是派生值，由 `PlayDetail/index.tsx` 的被动 effect 在旋转后从档案同步；
 * 而 `useSettingValue` 把值缓存在 `useState` 里、要等延迟的 `configUpdated` 才刷新，
 * 于是旋转后新方向的首帧会读到**上一个方向**的值并上屏（封面尺寸/圆角、歌词字号等闪烁）。
 * 本 hook 在渲染期就按「当前方向」从档案取值，从根上消除这一类问题。
 *
 * 取值结果与 `activatePlayDetailProfile` 会写进扁平设置的值完全一致，
 * 差别只在于时机（同步 vs. effect 同步后）。
 *
 * 参数沿用原来的扁平设置键，调用处只需把 `useSettingValue` 换成 `usePlayDetailProfileValue`。
 */
export const usePlayDetailProfileValue = <T extends PlayDetailProfileFlatKey>(
  flatKey: T
): LX.AppSetting[T] => {
  const style = useSettingValue('playDetail.style.newUI')
  const landscape = useHorizontalMode()
  const profiles = useSettingValue('playDetail.profiles')

  const profileKey: PlayDetailProfileKey = getPlayDetailProfileKey(style, landscape)
  const field = FLAT_KEY_TO_PROFILE_FIELD[flatKey]
  // 旧版本存档可能缺字段，缺时回落到默认档案
  const stored = profiles?.[profileKey] as Partial<LX.PlayDetailProfile> | undefined
  const value = stored?.[field] ?? defaultProfiles[profileKey][field]
  // 映射表两侧类型一致，这里只是让 TS 把联合类型收窄回具体键的类型
  return value as LX.AppSetting[T]
}
