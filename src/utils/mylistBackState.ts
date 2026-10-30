// 全局桥接：NewListUI 的返回处理函数
// 解决 BackHandler LIFO 顺序被破坏导致 NewListUI 的 handler 被跳过的问题
import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'

let handler: (() => void) | null = null
const listeners = new Set<(active: boolean) => void>()

/*
  我的列表页当前是否是用户眼前那一页。

  ⚠️ 2026-09-27 新增：我的列表的页内详情（分类列表 / 自建歌单详情）会各自往 RN
  BackHandler 上注册一个 handler，而主页各 nav 页是 PagerView 常驻、不卸载的 ——
  用户在「我的列表」打开卡片后横向滑到「在线列表」，这些 handler 依然挂着，且注册
  时间比 Home 的兜底 handler 晚（LIFO：后注册的先执行），于是返回事件被我的列表链
  路抢先消费：人明明在在线列表，返回却关掉了我的列表里刚打开的卡片。
  所有我的列表链路的返回处理（BackHandler、右滑手势）都必须先过这个判定。
  2026-10-30 起判定要按布局分开，因为 v3 里 Mylist 换了宿主：
  - v1 / v2：Mylist 是 `nav_love` 那一页，navActiveId === 'nav_love' 即可见；
  - v3：`nav_love` 已改为「首页」入口（渲染样式四 `HomePage`），Mylist 变成
    「我的」页（`nav_my_playlist` → `Views/OnlinePlaylist` → `V3MinePage`）里的页内二级视图。
    所以 v3 要认 `nav_my_playlist`，且**不能**再认 `nav_love` ——
    否则用户在首页按返回，会被「我的」页里残留的 handler 抢走。
*/
export function isMylistPageActive() {
  if (settingState.setting['list.uiLayout'] === 'v3') {
    return commonState.navActiveId === 'nav_my_playlist'
  }
  return commonState.navActiveId === 'nav_love'
}

export function setMylistBackHandler(h: (() => void) | null) {
  handler = h
  for (const listener of listeners) listener(h !== null)
}

export function getMylistBackHandler() {
  return handler
}

export function subscribeMylistDetail(listener: (active: boolean) => void) {
  listeners.add(listener)
  listener(handler !== null)
  return () => listeners.delete(listener)
}
