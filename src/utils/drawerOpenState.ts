/**
 * Drawer (sidebar) open state - read by the hardware back handlers.
 *
 * 2026-11-05 report: "I asked to close the sidebar and you closed the screen instead".
 * Back handling lives in three separate BackHandlers (Home / Main / Setting) and none of
 * them can see the drawer's internal `openRef`, so a back press with the drawer open fell
 * through to page switching or the exit prompt and the sidebar stayed open.
 *
 * This module does one thing: the drawer writes its state here on open/close and the back
 * handlers ask it first. In memory only, not persisted, does not trigger a render
 * (it is not a store - do not turn it into useSettingValue).
 *
 * `setDrawerOpenState(false)` must also run when the drawer unmounts, otherwise the flag
 * survives a screen switch that unmounts the drawer host.
 */
let drawerOpen = false

export const setDrawerOpenState = (open: boolean) => {
  drawerOpen = open
}

export const isDrawerOpen = () => drawerOpen
