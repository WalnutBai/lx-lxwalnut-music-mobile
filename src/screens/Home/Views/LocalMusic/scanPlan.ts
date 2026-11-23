export interface ScanPlanInput {
  onlyScanFolders: boolean
  scanFolders: string[]
  blockFolders: string[]
  blockEnabled: boolean
  ownDownloadDir: string
  externalRoots: string[]
}

export interface ScanPlan {
  whitelistEmpty: boolean
  ownListedExplicitly: boolean
  baseRoots: string[]
  ownExcluded: boolean
  ownNeedForced: boolean
  treeBlockFolders: string[]
  treeSkipBlocked: boolean
  skipBlocked: boolean
}

export const normPath = (p: string): string =>
  p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p

export const isAncestorOrSelf = (ancestor: string, path: string): boolean => {
  const a = normPath(ancestor)
  const p = normPath(path)
  return p === a || p.startsWith(`${a}/`)
}

export const isBlocked = (path: string, blockFolders: string[]): boolean =>
  blockFolders.some((folder) => !!folder && isAncestorOrSelf(folder, path))

export const dedupRoots = (roots: string[]): string[] => {
  const unique = Array.from(new Set(roots.map(normPath).filter((r) => !!r)))
  return unique.filter(
    (root) => !unique.some((other) => other !== root && isAncestorOrSelf(other, root))
  )
}

export const planScan = (input: ScanPlanInput): ScanPlan => {
  const { onlyScanFolders, blockEnabled, ownDownloadDir, externalRoots } = input
  const manualScanFolders = input.scanFolders.filter((r) => !!r)
  const blockFolders = input.blockFolders.filter((r) => !!r)
  const whitelistEmpty = manualScanFolders.length === 0
  const ownListedExplicitly = manualScanFolders.some(
    (root) => normPath(root) === normPath(ownDownloadDir)
  )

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

export const canScanOwnDownloadDir = (
  input: Pick<
    ScanPlanInput,
    'onlyScanFolders' | 'scanFolders' | 'blockFolders' | 'blockEnabled' | 'ownDownloadDir'
  >
): boolean => {
  const manual = input.scanFolders.filter((r) => !!r)
  if (input.onlyScanFolders) {
    if (!manual.length) return true
    return manual.some((root) => normPath(root) === normPath(input.ownDownloadDir))
  }
  if (!input.blockEnabled) return true
  return !isBlocked(
    input.ownDownloadDir,
    input.blockFolders.filter((r) => !!r)
  )
}
