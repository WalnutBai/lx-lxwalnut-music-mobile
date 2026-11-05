import commonState from '@/store/common/state'
import { setNavActiveId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'

/**
 * 样式三的「实体页 / 工具页」返回语义（2026-11-03 用户定义）。
 *
 * · **实体页**（侧边栏发现 + 音乐库）：首页 / 搜索 / 榜单 / 本地音乐 / 我的 / 云盘。
 *   它们是顶层页，返回 = 交给系统（回桌面）。
 * · **工具页**（侧边栏工具组）：小爱协同 / 下载 / 插件 / 主题 / 设置。
 *   它们是叠在实体页之上的次级页，返回 = 回到进入它之前那个实体页。
 *
 * 顶栏左侧按钮据此切换：实体页显示汉堡（开抽屉），工具页显示返回箭头。
 */
export const ENTITY_NAV_IDS: ReadonlyArray<NAV_ID_Type> = [
  'nav_love',
  'nav_search',
  'nav_top',
  'nav_plaza_songlist',
  'nav_local_music',
  'nav_my_playlist',
  'nav_onedrive',
  'nav_webdav',
]

export const isEntityNav = (id: string) => ENTITY_NAV_IDS.includes(id as NAV_ID_Type)

/** 最近一次停留的实体页（工具页返回的目标） */
let lastEntityNavId: NAV_ID_Type = 'nav_love'

/** 当前可见的导航页顺序（由 `Main` 注册）。返回时按它向前找最近的实体页 */
let visibleIds: string[] = []
export const setVisibleNavIds = (ids: string[]) => {
  visibleIds = ids
}

/** 由 `Main.tsx` 在 `navActiveId` 变化时调用，只在落到实体页时更新 */
export const trackEntityNav = (id: NAV_ID_Type) => {
  if (isEntityNav(id)) lastEntityNavId = id
}

export const getLastEntityNavId = () => lastEntityNavId

/**
 * 返回相关的运行时快照（2026-11-03 排查"侧滑返回失效"用）。
 * `Main` 的返回 handler 每次触发都会打印它：
 *   · `current` —— 系统认为当前是哪一页；
 *   · `lastEntityNavId` —— 记住的上一个实体页（工具页的返回目标）；
 *   · `visibleIds` —— pager 当前可见页顺序（兜底查找用）。
 * 这三者只要有一个对不上，就能立刻看出是"没有工具页"还是"记住了错的实体页"。
 */
export const getBackDebugState = () => ({
  current: commonState.navActiveId,
  lastEntityNavId,
  visibleIds,
  /** 组件栈（RNN 的 appear/disappear 维护）：用于判断上面是否压着 screen / modal */
  screens: commonState.componentIds.map((item) => item.name).join('|'),
})

/**
 * 首页是否在最上层。
 *
 * ⚠️ 2026-11-04 修「公告弹窗打开时按返回，退的是下面的设置子页」：
 * 之前用 `componentIds.length > 1` 判断"上面有没有东西"，但 RNN 的 **Modal**
 * 不一定按预期计入那个数组；更可靠的是看**栈顶是不是首页**。
 * 只要栈顶不是 home（播放详情、公告/版本弹窗、主题编辑器…），首页与设置的返回处理一律让位，
 * 由那一层自己消费。
 */
export const isHomeOnTop = () => {
  /*
    ⚠️ 2026-11-04 第二次修正：上一版拿"栈顶名字是否等于 home"判断，结果**全都不拦截**了
    （`componentIds` 里存的是 RNN 注册名，不是 `COMPONENT_IDS` 枚举，比较永远不成立）。
    现在恢复成"只有首页一个 component 时才由它处理"，这是唯一可靠的判据。
    Overlay（公告 / 版本弹窗）不进入这个数组，所以它们自己处理返回 —— 见 `AnnouncementModal`。
  */
  return commonState.componentIds.length <= 1
}

/**
 * 工具页返回：切回**进入工具页之前停留的那个实体页**。
 *
 * ⚠️ 2026-11-03 第四版（现场日志 `nav_theme => nav_onedrive`）：
 * 上一版按"可见页顺序向前找最近的实体页"，但工具组排在列表末尾，
 * 它前面紧挨着的是**云盘**（`nav_onedrive`）—— 于是从任何工具页返回都回到云盘，
 * 用户要的是"我刚从哪个实体页进来的就回哪"。
 *
 * 现在优先用 `lastEntityNavId`（`Main` 在 `navActiveId` 落到实体页时实时记录），
 * 它记不住时才退回"向前找"。
 */
export const backToEntityNav = () => {
  const current = commonState.navActiveId
  if (isEntityNav(lastEntityNavId) && lastEntityNavId !== current) {
    if (__DEV__) {
      console.log(`[v3Back] backToEntityNav 用 lastEntityNavId：${current} → ${lastEntityNavId}`)
    }
    setNavActiveId(lastEntityNavId)
    return
  }
  // 兜底：按可见顺序向前找最近实体页
  const index = visibleIds.indexOf(current)
  if (index > 0) {
    for (let i = index - 1; i >= 0; i--) {
      const id = visibleIds[i]
      if (isEntityNav(id)) {
        if (__DEV__) {
          console.log(`[v3Back] backToEntityNav 向前找：${current} → ${id}`)
        }
        setNavActiveId(id as NAV_ID_Type)
        return
      }
    }
  }
  if (__DEV__) {
    console.log(
      `[v3Back] backToEntityNav 兜底（可能无效）：current=${current} last=${lastEntityNavId} visible=${visibleIds.join('|')}`
    )
  }
  setNavActiveId(lastEntityNavId)
}

/** 当前页是否工具页（顶栏要显示返回箭头而不是汉堡） */
export const isToolNav = () => !isEntityNav(commonState.navActiveId)

/** 工具页显式清单：判断只认它们，认不出来一律当实体页（宁可多显示汉堡） */
export const TOOL_NAV_IDS: ReadonlyArray<string> = [
  'nav_xiaoai',
  'nav_download',
  'nav_plugin_manage',
  'nav_theme',
  'nav_setting',
]

/**
 * 顶栏该不该显示「返回」。
 *
 * ⚠️ 2026-11-03 第二版：改成**工具页白名单**判断。
 * 上一版用 `!isEntityNav()`（实体页黑名单）—— 实体页清单漏一个，
 * 它就会被当成工具页、把汉堡换成返回（用户报「首页等实体界面的侧边按钮被删了」）。
 * 白名单的失效方向是安全的：认不出来 → 显示汉堡，绝不吞掉抽屉入口。
 */
export const shouldShowTopBarBack = () => TOOL_NAV_IDS.includes(commonState.navActiveId)
