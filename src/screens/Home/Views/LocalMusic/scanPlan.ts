/**
 * 本地音乐扫描的「纯决策层」。
 *
 * 只做路径/配置的判定，不碰文件系统、不碰 RN、不碰设置存储 —— 目的是让
 * `scripts/autotest` 能用 Node 直接跑单测（真机行为不再只靠手点）。
 * `scan.ts` 只负责拿输入、执行扫描，规则全部收敛到这里。
 */

export interface ScanPlanInput {
  onlyScanFolders: boolean
  scanFolders: string[]
  blockFolders: string[]
  blockEnabled: boolean
  /** 当前下载目录（`download.path` 或默认 `${MusicDir}/LX-X Music`） */
  ownDownloadDir: string
  /** 全盘扫描的根（`getExternalStoragePaths()` 的结果；白名单模式下不用传） */
  externalRoots: string[]
}

export interface ScanPlan {
  /** 白名单列表是否为空（为空时下载目录就是默认根） */
  whitelistEmpty: boolean
  /** 用户是否显式把下载目录本身写进了白名单 */
  ownListedExplicitly: boolean
  /** 实际要遍历的根目录 */
  baseRoots: string[]
  /** 下载目录是否被排除（不参与扫描） */
  ownExcluded: boolean
  /** 是否需要在 baseRoots 之外补扫下载目录 */
  ownNeedForced: boolean
  /** 传给 scanTree 的「跳过目录」列表 */
  treeBlockFolders: string[]
  treeSkipBlocked: boolean
  /** 全盘模式下是否应用用户的排除列表 */
  skipBlocked: boolean
}

export const normPath = (p: string): string => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p)

export const isAncestorOrSelf = (ancestor: string, path: string): boolean => {
  const a = normPath(ancestor)
  const p = normPath(path)
  return p === a || p.startsWith(`${a}/`)
}

export const isBlocked = (path: string, blockFolders: string[]): boolean =>
  blockFolders.some((folder) => !!folder && isAncestorOrSelf(folder, path))

/** 去重 + 去掉被其它根包含的根，避免同一目录被扫两遍 */
export const dedupRoots = (roots: string[]): string[] => {
  const unique = Array.from(new Set(roots.map(normPath).filter((r) => !!r)))
  return unique.filter((root) => !unique.some((other) => other !== root && isAncestorOrSelf(other, root)))
}

export const planScan = (input: ScanPlanInput): ScanPlan => {
  const { onlyScanFolders, blockEnabled, ownDownloadDir, externalRoots } = input
  const manualScanFolders = input.scanFolders.filter((r) => !!r)
  const blockFolders = input.blockFolders.filter((r) => !!r)
  const whitelistEmpty = manualScanFolders.length === 0
  const ownListedExplicitly = manualScanFolders.some(
    (root) => normPath(root) === normPath(ownDownloadDir)
  )

  /*
    规则（与 UI 文案「仅扫描文件夹（为空默认下载路径）」一致）：
    1. 白名单 + 列表非空 → 下载目录不参与（除非用户显式列出了它）；
    2. 白名单 + 列表为空 → 下载目录就是默认扫描根；
    3. 全盘模式 → 只看「排除文件夹」是否命中下载目录。
  */
  const ownExcluded = onlyScanFolders
    ? !whitelistEmpty && !ownListedExplicitly
    : !!blockEnabled && isBlocked(ownDownloadDir, blockFolders)

  const baseRaw = onlyScanFolders
    ? whitelistEmpty
      ? ownDownloadDir
        ? [ownDownloadDir]
        : []
      : manualScanFolders
    : externalRoots.filter((r) => !!r)
  const baseRoots = dedupRoots(baseRaw)

  const ownCoveredByBase = baseRoots.some((r) => isAncestorOrSelf(r, ownDownloadDir))
  const ownNeedForced = !ownExcluded && !ownCoveredByBase

  // ⚠️ 全盘模式必须把用户的排除列表传下去，否则「排除文件夹」会静默失效
  const treeBlockFolders = onlyScanFolders
    ? whitelistEmpty || ownListedExplicitly
      ? []
      : [ownDownloadDir]
    : blockFolders

  return {
    whitelistEmpty,
    ownListedExplicitly,
    baseRoots,
    ownExcluded,
    ownNeedForced,
    treeBlockFolders,
    treeSkipBlocked: onlyScanFolders ? true : !onlyScanFolders && !!blockEnabled,
    skipBlocked: !onlyScanFolders && !!blockEnabled,
  }
}

/**
 * 自身下载目录当前是否允许被「下拉刷新 / 下载完成增量扫描」扫到。
 * 与 `planScan` 的规则同源：白名单为空、或白名单里显式包含它、或全盘模式且没被排除。
 */
export const canScanOwnDownloadDir = (
  input: Pick<ScanPlanInput, 'onlyScanFolders' | 'scanFolders' | 'blockFolders' | 'blockEnabled' | 'ownDownloadDir'>
): boolean => {
  const manual = input.scanFolders.filter((r) => !!r)
  if (input.onlyScanFolders) {
    if (!manual.length) return true
    return manual.some((root) => normPath(root) === normPath(input.ownDownloadDir))
  }
  if (!input.blockEnabled) return true
  return !isBlocked(input.ownDownloadDir, input.blockFolders.filter((r) => !!r))
}
