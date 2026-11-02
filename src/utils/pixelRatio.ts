/**
 * Created by qianxin on 17/6/1.
 * Screen utility class
 * UI design baseline, iPhone 6
 * width:375
 * height:667
 */
import { PixelRatio } from 'react-native'
import { windowSizeTools } from './windowSizeTools'

const designWidth = 375.0
const designHeight = 667.0

let screenW = 0
let screenH = 0
let fontScale = PixelRatio.getFontScale()
let pixelRatio = PixelRatio.get()
let screenPxW = 0
let screenPxH = 0
let scale = 1

const recalc = () => {
  const size = windowSizeTools.getSize()
  screenW = size.width
  screenH = size.height
  if (screenW > screenH) {
    const temp = screenW
    screenW = screenH
    screenH = temp
  }
  fontScale = PixelRatio.getFontScale()
  pixelRatio = PixelRatio.get()
  screenPxW = PixelRatio.getPixelSizeForLayoutSize(screenW)
  screenPxH = PixelRatio.getPixelSizeForLayoutSize(screenH)

  const scaleW = screenPxW / designWidth
  const scaleH = screenPxH / designHeight
  scale = Math.min(scaleW, scaleH, 3.1)
}

windowSizeTools.onSizeChanged(() => recalc())
recalc()

export function getTextSize(size: number) {
  // console.log('screenW======' + screenW)
  // console.log('screenPxW======' + screenPxW)
  let scaleWidth = screenW / designWidth
  let scaleHeight = screenH / designHeight
  // console.log(scaleWidth, scaleHeight)
  let scale = Math.min(scaleWidth, scaleHeight, 1.3)
  size = Math.floor((size * scale) / fontScale)
  // console.log(size)
  return size
}
export function setSpText(size: number) {
  return getTextSize(size) * global.lx.fontSize
}

export function getIconSize(size: number) {
  let scaleWidth = screenW / designWidth
  let scaleHeight = screenH / designHeight
  let scale = Math.min(scaleWidth, scaleHeight, 1.3)
  return Math.floor(size * scale)
}

export function getLayoutScale(size: number) {
  return getIconSize(size) * (global as unknown as { lx: { fontSize: number } }).lx.fontSize
}

export function getPageScale(width: number) {
  if (!width || width <= 869) return 1
  return width / 869
}

export function getPageScaleSoft(width: number) {
  if (!width || width <= 869) return 1
  return 1 + (width / 869 - 1) / 2
}

export function getPlayerBarScale(width: number) {
  const soft = getPageScaleSoft(width)
  return soft <= 1 ? 1 : 1 + (soft - 1) / 2
}

export function getLandscapePageScale(width: number, height: number) {
  if (!width || !height) return 1
  return (Math.min(width / 869, height / 401) * 401) / 375
}

export function scaleSizeH(size: number) {
  // console.log(screenPxH / designHeight)
  // let scaleHeight = size * Math.min(screenPxH / designHeight, 3.1)
  let scaleHeight = size * scale
  size = Math.floor(scaleHeight / pixelRatio)
  return size * global.lx.fontSize
}

export function scaleSizeW(size: number) {
  // console.log(screenPxW / designWidth)
  // let scaleWidth = size * Math.min(screenPxW / designWidth, 3.1)
  let scaleWidth = size * scale
  size = Math.floor(scaleWidth / pixelRatio)
  return size * global.lx.fontSize
}

export const scaleSizeWR = (size: number) => {
  return size * 2 - scaleSizeW(size)
}

export const scaleSizeHR = (size: number) => {
  return size * 2 - scaleSizeH(size)
}

export const scaleSizeAbsHR = (size: number) => {
  let scaleHeight = size * scale
  return size * 2 - Math.floor(scaleHeight / pixelRatio)
}
