
export const PAGE = {
  paddingH: 12,
  sectionGapV: 18,
  scrollPaddingTop: 8,
  rowGap: 10,
  sectionTitleGap: 10,
} as const

export const CARD = {
  square: 132,
  songSmall: 104,
  songFeature: 140,
  rowTall: { width: 156, height: 196 },
  rowWide: { width: 236, height: 160 },
  mv: 160,
  artistUnit: 52,
  artistAvatar: 44,
} as const


export const RADIUS = {
  playlistCard: 10,
  boardCard: 14,
  rowWideCard: 16,
  skeleton: 10,
} as const

export const DOCK = {
  miniRowH: 66,
  miniRowHCompact: 60,
  barH: 66,
  rowGap: 10,
  paddingH: 16,
  itemGap: 10,
  itemGapCompact: 8,
  floatBottomLift: 8,
  contentClearance: 162,
  clearanceMargin: 20,
  drawerClearance: 150,
  searchResultsClearance: 232,
  cornerRadius: 32,
  cornerRadiusInset: 0,
  maxItems: 5,
} as const

export const FONT = {
  sectionTitle: 15,
  sectionAction: 11,
  cardTitle: 12,
  cardSubtitle: 11,
  artistName: 11,
} as const

export const MINE = {
  pagePaddingH: 12,
  pagePaddingTop: 4,
  bottomClearanceExtra: 4,
  blockGap: 8,
  accountCard: { radius: 16, paddingH: 16, paddingV: 14, avatar: 52, avatarGap: 12 },
  accountFont: { name: 18, status: 13, stat: 12 },
  quickCard: {
    radius: 16,
    padding: 14,
    titleFont: 16,
    subFont: 12,
    gapTitleSub: 4,
    gapSubIcon: 10,
    iconBtn: 26,
    iconInner: 16,
    widthRatio: 0.46,
  },
  heart: { btn: 26, icon: 15, color: '#FF4D6D' },
  sectionTitle: { font: 13, paddingH: 4, paddingV: 2 },
  artistRow: { height: 76, radius: 14, paddingH: 16, paddingV: 8, avatar: 54 },
} as const

export const LIB = {
  widthRatio: 0.55,
  rowHeight: 48,
  rowIcon: 20,
  rowPaddingH: 12,
  rowPaddingV: 12,
  rowMarginH: 6,
  rowMarginV: 2,
  rowRadius: 12,
  rowFont: 14,
  maxVisibleRows: 8,
  cardRadius: 16,
  cardPaddingV: 6,
  searchRowRadius: 16,
  searchRowPaddingH: 16,
  searchRowPaddingV: 14,
  searchIcon: 20,
  searchFont: 14,
  hamburger: 18,
} as const

export const LIBPAGE = {
  doubleTapStripH: 56,
  gridRowPaddingH: 8,
  gridCardRadius: 16,
  gridCardPadding: 6,
  gridCoverDecodePx: 420,
  gridColumnsPhone: 2,
  gridColumnsTablet: 5,
  gridColumnsMin: 1,
  gridColumnsMax: 8,
  multiRowColumnsPortrait: 2,
  multiRowColumnsLandscape: 3,
  songRowRadius: 14,
  songRowPaddingH: 16,
  songRowPaddingHCompact: 20,
  songRowPaddingV: 10,
  songRowPaddingVCompact: 8,
  songRowTailGap: 0,
  songRowTailGapWithHandle: 8,
  fabSize: 46,
  fabIcon: 21,
  fabBottom: 176,
  fabRight: 22,
  indexBarMinSongs: 30,
  topBarDefaultStart: 64,
  topBarDefaultEnd: 128,
  titleEndPadding: 184,
  titleEndPaddingMultiSelect: 216,
  doubleTapSafeStartWithHamburger: 108,
  doubleTapSafeStartWithoutHamburger: 64,
  doubleTapSafeEndNormal: 180,
  doubleTapSafeEndMultiSelect: 216,
} as const

export const libPageTitleStartPadding = (hasHamburger: boolean, hasFilter: boolean): number => {
  if (hasHamburger) return hasFilter ? 108 : 64
  return hasFilter ? 108 : 20
}

export const LIBPAGE_TITLE_START = {
  hamburgerAndFilter: 108,
  hamburgerOnly: 64,
  filterOnly: 108,
  none: 20,
} as const

export const LIBSEARCH = {
  historyRowPaddingH: 16,
  historyRowPaddingV: 12,
  historyRowFont: 15,
  historyDeleteFont: 13,
  historyDeleteRadius: 8,
  historyDeletePadding: 8,
  historyDeletePaddingV: 4,
  historyLimit: 20,
  filterCount: 13,
} as const

export const SEARCH = {
  board: {
    rowsPerColumn: 6,
    rowHeight: 28,
    columnGap: 14,
    textSize: 12.5,
    rankGap: 6,
    rankColor: '#E0524F',
    rankWidth2: 18,
    rankWidth3: 24,
    columnWidthRatio: 0.6,
  },
  curtain: { maxHeight: 340, radius: 18 },
  chip: { radius: 999, paddingH: 14, paddingV: 8, font: 13 },
  historyHeader: { titleFont: 13, clearFont: 12 },
} as const

