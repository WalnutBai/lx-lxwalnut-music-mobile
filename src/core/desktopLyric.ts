import {
  hideDesktopLyricView,
  showDesktopLyricView,
  setSendLyricTextEvent,
  setLyric,
  play,
  pause,
  setPlaybackRate,
  toggleTranslation,
  toggleRoma,
  toggleLock,
  setColor,
  setAlpha,
  setTextSize,
  setShowToggleAnima,
  setSingleLine,
  setPosition,
  setMaxLineNum,
  setWidth,
  setLyricTextPosition,
  checkOverlayPermission,
  openOverlayPermissionActivity,
  onPositionChange,
  onLockChange,
} from '@/utils/nativeModules/lyricDesktop'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { tranditionalize } from '@/utils/simplify-chinese-main'
import { getPosition } from '@/plugins/player'
import { updateSetting } from '@/core/common.ts'
export { onLyricLinePlay } from '@/utils/nativeModules/lyricDesktop'

const isPositionPercent = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100

const DEFAULT_POSITION_Y = 15

const FALLBACK_TEXT_COLOR = 'rgba(7, 197, 86, 1)'
const FALLBACK_SHADOW_COLOR = 'rgba(0, 0, 0, 0.6)'
const MIN_TEXT_ALPHA = 0.1

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const FUNC_COLOR_RE =
  /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i

const readColorAlpha = (color: string): number => {
  const fn = FUNC_COLOR_RE.exec(color)
  if (fn) return fn[4] == null ? 1 : Number(fn[4])
  const hex = color.slice(1)
  // native side hands hex to Color.parseColor, which reads 8 digits as #AARRGGBB
  if (hex.length === 8) return parseInt(hex.slice(0, 2), 16) / 255
  if (hex.length === 4) return parseInt(hex.slice(0, 1), 16) / 15
  return 1
}

const isColorString = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const color = value.trim()
  return HEX_COLOR_RE.test(color) || FUNC_COLOR_RE.test(color)
}

// A fully transparent text color leaves only the shadow layer visible on screen.
const resolveTextColor = (value: unknown): string => {
  if (!isColorString(value)) {
    console.warn('[desktopLyric] invalid text color, fallback applied:', value)
    return FALLBACK_TEXT_COLOR
  }
  const color = value.trim()
  if (readColorAlpha(color) >= MIN_TEXT_ALPHA) return color
  console.warn('[desktopLyric] text color is near transparent, fallback applied:', color)
  return FALLBACK_TEXT_COLOR
}

const resolveShadowColor = (value: unknown): string => {
  if (isColorString(value)) return value.trim()
  console.warn('[desktopLyric] invalid shadow color, fallback applied:', value)
  return FALLBACK_SHADOW_COLOR
}

export const showDesktopLyric = async () => {
  const setting = settingState.setting

  let positionX = setting['desktopLyric.position.x']
  let positionY = setting['desktopLyric.position.y']

  if (!isPositionPercent(positionX)) positionX = (100 - setting['desktopLyric.width']) / 2
  if (!isPositionPercent(positionY)) positionY = DEFAULT_POSITION_Y

  if (
    positionX !== setting['desktopLyric.position.x'] ||
    positionY !== setting['desktopLyric.position.y']
  ) {
    updateSetting({
      'desktopLyric.position.x': positionX,
      'desktopLyric.position.y': positionY,
    })
  }

  await showDesktopLyricView({
    isShowToggleAnima: setting['desktopLyric.showToggleAnima'],
    isSingleLine: setting['desktopLyric.isSingleLine'],
    isLock: setting['desktopLyric.isLock'],
    unplayColor: resolveTextColor(setting['desktopLyric.style.lyricUnplayColor']),
    playedColor: resolveTextColor(setting['desktopLyric.style.lyricPlayedColor']),
    shadowColor: resolveShadowColor(setting['desktopLyric.style.lyricShadowColor']),
    opacity: setting['desktopLyric.style.opacity'],
    textSize: setting['desktopLyric.style.fontSize'],
    width: setting['desktopLyric.width'],
    maxLineNum: setting['desktopLyric.maxLineNum'],
    positionX,
    positionY,
    textPositionX: setting['desktopLyric.textPosition.x'],
    textPositionY: setting['desktopLyric.textPosition.y'],
  })
  let lrc = playerState.musicInfo.lrc ?? ''
  let tlrc = playerState.musicInfo.tlrc ?? ''
  let rlrc = playerState.musicInfo.rlrc ?? ''
  let lxlrc = playerState.musicInfo.lxlrc ?? ''
  if (setting['player.isS2t']) {
    lrc = tranditionalize(lrc)
    tlrc = tranditionalize(tlrc)
  }
  await setLyric(lrc, tlrc, rlrc, lxlrc)
  if (playerState.isPlay && !global.lx.gettingUrlId) {
    void getPosition().then((position) => {
      void play(position * 1000)
    })
  }
}

export const hideDesktopLyric = async () => {
  return hideDesktopLyricView()
}

export const playDesktopLyric = play
export const pauseDesktopLyric = pause
export const setDesktopLyric = setLyric
export const setDesktopLyricPlaybackRate = setPlaybackRate
export const toggleDesktopLyricTranslation = toggleTranslation
export const toggleDesktopLyricRoma = toggleRoma
export const toggleDesktopLyricLock = toggleLock
export const setDesktopLyricColor = async (
  unplayColor: string | null,
  playedColor: string | null,
  shadowColor: string | null
) => {
  return setColor(
    resolveTextColor(unplayColor ?? settingState.setting['desktopLyric.style.lyricUnplayColor']),
    resolveTextColor(playedColor ?? settingState.setting['desktopLyric.style.lyricPlayedColor']),
    resolveShadowColor(shadowColor ?? settingState.setting['desktopLyric.style.lyricShadowColor'])
  )
}
export const setDesktopLyricAlpha = setAlpha
export const setDesktopLyricTextSize = setTextSize
export const setShowDesktopLyricToggleAnima = setShowToggleAnima
export const setDesktopLyricSingleLine = setSingleLine
export const setDesktopLyricMaxLineNum = setMaxLineNum
export const setDesktopLyricWidth = setWidth
export const setDesktopLyricTextPosition = async (
  x: LX.AppSetting['desktopLyric.textPosition.x'] | null,
  y: LX.AppSetting['desktopLyric.textPosition.y'] | null
) => {
  return setLyricTextPosition(
    x ?? settingState.setting['desktopLyric.textPosition.x'],
    y ?? settingState.setting['desktopLyric.textPosition.y']
  )
}
export const checkDesktopLyricOverlayPermission = checkOverlayPermission
export const openDesktopLyricOverlayPermissionActivity = openOverlayPermissionActivity
export const onDesktopLyricPositionChange = onPositionChange
export const onDesktopLyricLockChange = onLockChange

export const showRemoteLyric = async (isSend: boolean) => {
  await setSendLyricTextEvent(isSend)
  if (isSend) {
    let lrc = playerState.musicInfo.lrc ?? ''
    let tlrc = playerState.musicInfo.tlrc ?? ''
    let rlrc = playerState.musicInfo.rlrc ?? ''
    let lxlrc = playerState.musicInfo.lxlrc ?? ''
    if (settingState.setting['player.isS2t']) {
      lrc = tranditionalize(lrc)
      tlrc = tranditionalize(tlrc)
    }
    await setLyric(lrc, tlrc, rlrc, lxlrc)
    if (playerState.isPlay && !global.lx.gettingUrlId) {
      void getPosition().then((position) => {
        void play(position * 1000)
      })
    }
  }
}
