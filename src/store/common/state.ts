import { type NAV_ID_Type, type COMPONENT_IDS } from '@/config/constant'

export interface InitState {
  fontSize: number
  statusbarHeight: number
  componentIds: Array<{ name: COMPONENT_IDS; id: string }>
  navActiveId: NAV_ID_Type
  lastNavActiveId: NAV_ID_Type
  sourceNames: Record<LX.OnlineSource | 'all', string>
  bgPic: string | null
  playlistTitle: string | null
  settingDetailTitle: string | null
  /**
   * 「子页面整屏覆盖」请求表：key = 发起时的首页导航页 id（navActiveId），值 = 请求数量。
   * 歌单详情等覆盖层以整屏形态打开时登记，首页顶栏据此隐藏，保证覆盖层独立、不被顶栏压住。
   * 用「按导航页计数」而不是单个布尔：首页各页常驻（PagerView 不回收），
   * 某个页里的详情层若在切到别的导航页后仍然挂载，不应该把别的页顶栏也隐藏掉。
   */
  fullscreenDetailCounts: Record<string, number>
}

const initData = {}

const state: InitState = {
  fontSize: global.lx.fontSize,
  statusbarHeight: 0,
  componentIds: [],
  navActiveId: 'nav_love',
  lastNavActiveId: 'nav_love',
  sourceNames: initData as InitState['sourceNames'],
  bgPic: null,
  playlistTitle: null,
  settingDetailTitle: null,
  fullscreenDetailCounts: {},
}

export default state
