
export const HEADER_RATIO = 0.48

export const LANDSCAPE_MIN_HEADER_HEIGHT = 280

export const PORTRAIT_MIN_HEADER_HEIGHT = 384

export const LANDSCAPE_DESC_MAX_HEIGHT = 40

export const SEARCH_BAR_EXTRA = 46

export const COVER_SIZE = 130

export const COVER_RADIUS = 12

export const INFO_RISE = 48

export const getDetailHeaderHeight = (
  winHeight: number,
  isLandscape: boolean,
  showSearchBar: boolean
) =>
  Math.max(
    Math.round(winHeight * HEADER_RATIO),
    (isLandscape ? LANDSCAPE_MIN_HEADER_HEIGHT : PORTRAIT_MIN_HEADER_HEIGHT) +
      (showSearchBar ? SEARCH_BAR_EXTRA : 0)
  )
