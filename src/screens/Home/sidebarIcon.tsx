import { View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'

/*
  Sidebar icons come from two different families (icomoon font glyphs and hand written SVG
  components), and each glyph carries its own padding inside its box. At the same nominal size
  the drawn ink differs by up to 1.5x, which is what made the cloud / download / JS / palette /
  gear entries look smaller than their neighbours.

  The factors below normalise the drawn extent by the larger side of the ink box, so a wide glyph
  (cloud, monitor) does not end up visually heavier than a square one. Values are measured from
  device screenshots; add an entry when a new sidebar icon lands, otherwise it keeps its raw size.
*/
const OPTICAL_SCALE: Record<string, number> = {
  'svg:onedrive': 1.38,
  'svg:web-visualizer': 1.21,
  'svg:setting-theme': 1.28,
  'svg:online-playlist': 1.12,
  'svg:local-music': 1.01,
  'svg:speaker': 1.05,
  'download-2': 1.22,
  javascript: 1.35,
  leaderboard: 1.21,
  setting: 1.24,
  home: 0.99,
  exit2: 0.97,
}

export const SIDEBAR_ICON_SIZE = 20

/** Every icon is centred inside a square of this ratio, so labels always start at the same x. */
export const SIDEBAR_ICON_BOX_RATIO = 1.5

export const renderSidebarIcon = (icon: string, size: number, color: string) => {
  const optical = Math.round(size * (OPTICAL_SCALE[icon] ?? 1))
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
