/**
 * 侧栏（抽屉）是否处于展开状态 —— 供**返回键**使用。
 *
 * 2026-11-05 用户报「我要求关闭侧边栏，你却把界面给关了」：
 * 返回键的处理分散在 `Home / Main / Setting` 三处 BackHandler 里，
 * 它们都拿不到 `DrawerLayoutFixed` 内部的 `openRef`，于是"侧栏开着按返回"会掉到
 * 后面的分支（切页 / 提示退出），侧栏反而关不掉。
 *
 * 这里只做一件事：抽屉在开/关时把状态写进来，返回键先问这一句。
 * ⚠️ 纯内存、不持久化、不触发渲染（不是 store，别改成 useSettingValue）。
 */
let drawerOpen = false

export const setDrawerOpenState = (open: boolean) => {
  drawerOpen = open
}

export const isDrawerOpen = () => drawerOpen
