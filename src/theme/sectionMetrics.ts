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
