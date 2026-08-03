const { RGB_Linear_Shade, RGB_Alpha_Shade } = require('./colorUtils')

const rgbToHex = (color) => {
  if (!color) return '#ffffff'
  if (color.startsWith('#')) return color
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!match) return color
  const r = parseInt(match[1]).toString(16).padStart(2, '0')
  const g = parseInt(match[2]).toString(16).padStart(2, '0')
  const b = parseInt(match[3]).toString(16).padStart(2, '0')
  const aMatch = color.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/)
  if (aMatch) {
    const a = Math.round(parseFloat(aMatch[1]) * 255).toString(16).padStart(2, '0')
    return `#${r}${g}${b}${a}`
  }
  return `#${r}${g}${b}`
}

const hexToRgb = (hex) => {
  if (!hex) return 'rgb(0, 0, 0)'
  if (hex.startsWith('rgb')) return hex
  let h = hex.replace('#', '').trim()
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  if (h.length < 6) return 'rgb(0, 0, 0)'
  const r = parseInt(h.substring(0, 2), 16)
  const g = parseInt(h.substring(2, 4), 16)
  const b = parseInt(h.substring(4, 6), 16)
  if (isNaN(r) || isNaN(g) || isNaN(b)) return 'rgb(0, 0, 0)'
  return `rgb(${r}, ${g}, ${b})`
}

const normalizeInput = (color) => {
  if (!color) return 'rgb(0, 0, 0)'
  if (color.startsWith('#')) return hexToRgb(color)
  return color
}

const convertOutputToHex = (colors) => {
  const result = {}
  for (const [key, value] of Object.entries(colors)) {
    result[key] = rgbToHex(value)
  }
  return result
}

exports.createThemeColors = (rgbaColor, fontRgbaColor, isDark) => {
  const primaryRgb = normalizeInput(rgbaColor)
  const fontRgb = normalizeInput(fontRgbaColor)

  const colors = {
    'c-primary': primaryRgb,
  }

  let preColor = primaryRgb
  for (let i = 1; i < 11; i += 1) {
    preColor = RGB_Linear_Shade(isDark ? 0.2 : -0.1, preColor)
    colors[`c-primary-dark-${i * 100}`] = preColor
    for (let j = 1; j < 10; j += 1) {
      colors[`c-primary-dark-${i * 100}-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
      colors[`c-primary-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, primaryRgb)
    }
  }
  preColor = primaryRgb
  for (let i = 1; i < 10; i += 1) {
    preColor = RGB_Linear_Shade(isDark ? -0.1 : 0.2, preColor)
    colors[`c-primary-light-${i * 100}`] = preColor
    for (let j = 1; j < 10; j += 1) {
      colors[`c-primary-light-${i * 100}-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
    }
  }
  preColor = RGB_Linear_Shade(isDark ? -0.35 : 1, preColor)
  colors[`c-primary-light-${1000}`] = preColor
  for (let j = 1; j < 10; j += 1) {
    colors[`c-primary-light-${1000}-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
  }

  colors['c-theme'] = isDark ? colors['c-primary-light-900'] : primaryRgb

  const fontColors = createFontColors(fontRgb, isDark)
  return convertOutputToHex({ ...colors, ...fontColors })
}

const createFontColors = (rgbaColor, isDark) => {
  // rgb(238, 238, 238)
  // let prec = 'rgb(255, 255, 255)'
  if (rgbaColor == null) rgbaColor = isDark ? 'rgb(229, 229, 229)' : 'rgb(33, 33, 33)'
  if (isDark) return createFontDarkColors(rgbaColor)

  let colors = {
    'c-1000': rgbaColor,
  }
  let step = isDark ? -0.05 : 0.05
  for (let i = 1; i < 21; i += 1) {
    colors[`c-${String(1000 - 50 * i).padStart(3, '0')}`] = RGB_Linear_Shade(step * i, rgbaColor)
  }
  // console.log(colors)
  return colors
}

const createFontDarkColors = (rgbaColor) => {
  // rgb(238, 238, 238)
  // let prec = 'rgb(255, 255, 255)'

  let colors = {
    'c-1000': rgbaColor,
  }
  const step = -0.05
  let preColor = rgbaColor
  for (let i = 1; i < 21; i += 1) {
    preColor = RGB_Linear_Shade(step, preColor)
    colors[`c-${String(1000 - 50 * i).padStart(3, '0')}`] = preColor
  }

  // console.log(colors)
  return colors
}

// console.log(createFontColors('rgb(33, 33, 33)', false))
// console.log(createFontColors('rgb(255, 255, 255)', true))

// console.log(createFontDarkColors('rgb(255, 255, 255)'))
