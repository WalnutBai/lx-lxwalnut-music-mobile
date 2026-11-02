
export const LIBRARY_LAYOUT = {
  LIST: 0,
  MULTI_ROW: 1,
  GRID: 2,
  DETAILS: 3,
} as const

export type LibraryLayout = (typeof LIBRARY_LAYOUT)[keyof typeof LIBRARY_LAYOUT]

const ORDER_GRID = 0
const ORDER_DETAILS = 1
const ORDER_MULTI_ROW = 2
const ORDER_LIST = 3

export function libraryLayoutOrder(layout: number): number {
  switch (layout) {
    case LIBRARY_LAYOUT.LIST:
      return ORDER_LIST
    case LIBRARY_LAYOUT.MULTI_ROW:
      return ORDER_MULTI_ROW
    case LIBRARY_LAYOUT.DETAILS:
      return ORDER_DETAILS
    default:
      return ORDER_GRID
  }
}

export function libraryLayoutForOrder(order: number): LibraryLayout {
  const clamped = Math.min(Math.max(order, ORDER_GRID), ORDER_LIST)
  switch (clamped) {
    case ORDER_LIST:
      return LIBRARY_LAYOUT.LIST
    case ORDER_MULTI_ROW:
      return LIBRARY_LAYOUT.MULTI_ROW
    case ORDER_DETAILS:
      return LIBRARY_LAYOUT.DETAILS
    default:
      return LIBRARY_LAYOUT.GRID
  }
}

export function nextLibrarySongLayout(current: number): LibraryLayout {
  switch (current) {
    case LIBRARY_LAYOUT.LIST:
      return LIBRARY_LAYOUT.MULTI_ROW
    case LIBRARY_LAYOUT.MULTI_ROW:
      return LIBRARY_LAYOUT.DETAILS
    case LIBRARY_LAYOUT.DETAILS:
      return LIBRARY_LAYOUT.GRID
    default:
      return LIBRARY_LAYOUT.LIST
  }
}

export function libraryLayoutColumnCount(options: {
  layout: number
  landscape: boolean
  gridColumns: number
}): number {
  const { layout, landscape, gridColumns } = options
  if (layout === LIBRARY_LAYOUT.MULTI_ROW) return landscape ? 3 : 2
  if (layout === LIBRARY_LAYOUT.GRID) return Math.min(Math.max(Math.round(gridColumns), 1), 8)
  return 1
}

export function libraryLayoutAnchorSongIndex(firstVisibleItemIndex: number, columns: number): number {
  const first = Math.max(0, Math.floor(firstVisibleItemIndex))
  return columns > 1 ? first * columns : first
}

export function libraryLayoutItemIndexForSong(songIndex: number, columns: number): number {
  const song = Math.max(0, Math.floor(songIndex))
  return columns > 1 ? Math.floor(song / columns) : song
}

export function libraryLayoutAfterPinch(
  currentLayout: number,
  scaleDelta: number,
  threshold = 0.2
): LibraryLayout {
  if (scaleDelta >= threshold) return libraryLayoutForOrder(libraryLayoutOrder(currentLayout) - 1)
  if (scaleDelta <= -threshold) return libraryLayoutForOrder(libraryLayoutOrder(currentLayout) + 1)
  return currentLayout as LibraryLayout
}

export function libraryBoundaryElasticScale(rawOverPull: number): number {
  const eased = (raw: number): number => {
    if (raw > 0) {
      const v = Math.min(Math.max(raw / 3, 0), 1)
      return Math.sqrt(v * 0.2) * 0.2
    }
    if (raw < 0) {
      const reverse = (1 - Math.min(Math.max(1 + raw, 0.1), 1)) / 0.9
      return -(Math.sqrt(Math.min(Math.max(reverse, 0), 1) * 0.2) * 0.2)
    }
    return 0
  }
  const scale = 1 + eased(rawOverPull)
  return Math.min(Math.max(scale, 0.9105), 1.0895)
}
