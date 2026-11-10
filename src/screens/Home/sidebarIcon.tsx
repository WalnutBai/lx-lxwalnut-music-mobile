import { View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'

export const SIDEBAR_ICON_SIZE = 20

/*
  Icons come from three families (icomoon font glyphs, hand written SVG components, heroicons
  paths) and each one carries its own padding inside its box: at the same nominal size the drawn
  ink differed by up to 1.7x, which is what made the cloud / download / JS / gear entries look
  bigger or smaller than their neighbours.

  Every entry records the ink extent (width x height, dp) that glyph draws at SIDEBAR_ICON_SIZE,
  measured from its geometry: ink ratio inside its own viewBox x the scale the component already
  applies internally. The factor is derived, never hand written - SIDEBAR_ICON_SIZE / sqrt(w * h) -
  so base x factor is the same number for every icon and they all land on the same ink area.
  To tune one glyph, move its two numbers here; that is the only variable in play.

  `OPTICAL_TWEAK` stays next to it for the eyeball pass the geometry cannot capture (a cloud reads
  lighter than a gear at equal ink area). It multiplies the derived factor, so a tweaked icon is
  intentionally no longer exactly on the equal-area line - keep the list short.
*/
const ICON_INK_BASE: Record<string, [number, number]> = {
  // svg
  'svg:onedrive': [18.0, 11.96],
  'svg:web-visualizer': [16.67, 15.0],
  'svg:setting-theme': [15.58, 15.58], // component already scales 1.1
  'svg:online-playlist': [18.93, 17.69], // component already scales 1.1
  'svg:local-music': [20.0, 20.0],
  'svg:speaker': [20.94, 19.02], // component already scales 1.75
  'svg:music-recognition': [16.5, 17.19],
  // icomoon font
  'search-2': [20.0, 20.0],
  love: [19.99, 20.36],
  album: [20.0, 20.0],
  leaderboard: [20.0, 20.0],
  music_time: [17.19, 17.19],
  home: [18.46, 20.0],
  exit2: [19.83, 20.0],
  // heroicons
  javascript: [15.0, 15.0],
  setting: [15.0, 15.0],
  'download-2': [15.0, 15.0],
}

const OPTICAL_TWEAK: Record<string, number> = {
  'svg:onedrive': 0.88,
  'svg:setting-theme': 1.05,
  'svg:local-music': 1.12,
  'svg:online-playlist': 1.05,
  javascript: 0.9375,
}

const opticalSize = (icon: string, size: number) => {
  const base = ICON_INK_BASE[icon]
  if (!base) return Math.round(size)
  const factor = SIDEBAR_ICON_SIZE / Math.sqrt(base[0] * base[1])
  return Math.round(size * factor * (OPTICAL_TWEAK[icon] ?? 1))
}

/** Every icon is centred inside a square of this ratio, so labels always start at the same x. */
export const SIDEBAR_ICON_BOX_RATIO = 1.5

export const renderSidebarIcon = (icon: string, size: number, color: string) => {
  const optical = opticalSize(icon, size)
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} rawSize={optical} color={color} />
  }
  return <Icon name={icon} rawSize={optical} color={color} />
}

export const SidebarIcon = ({
  icon,
  size,
  color,
}: {
  icon: string
  size: number
  color: string
}) => {
  const box = Math.round(size * SIDEBAR_ICON_BOX_RATIO)
  return (
    <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
      {renderSidebarIcon(icon, size, color)}
    </View>
  )
}
