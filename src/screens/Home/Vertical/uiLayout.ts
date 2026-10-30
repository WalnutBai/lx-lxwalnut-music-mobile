/**
 * 「样式四 = 双排底栏外壳」的**唯一判断点**。
 *
 * 2026-10-30 重写：原先这行住在 `dockVariant.ts`，那个文件整体已被删除（用户要求清掉自造件）。
 * 但「`list.uiLayout` 的哪一档走 v4 外壳」这个判断必须只有一处，所以单独留在这里，
 * 谁都不许在别处再写 `=== 'v4'` 字面量。
 */
export const isDockLayout = (uiLayout: string | undefined | null): boolean => uiLayout === 'v4'
