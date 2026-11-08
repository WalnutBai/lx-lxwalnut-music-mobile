import { windowSizeTools } from '@/utils/windowSizeTools'

/*
  Single source of truth for every size that follows the screen.

  The scale is a sub-linear function of the shortest screen edge:
  a bigger screen means bigger UI, a smaller screen means smaller UI, but the growth
  is damped (0.45 power) so a tablet does not end up at 2x while phones stay at 1.00.
  The shortest edge is used instead of the width so rotating the device never changes
  the size of anything.
*/
export const BASELINE_DP = 393
export const SCALE_EXPONENT = 0.45

export type Breakpoint = 'compact' | 'medium' | 'expanded' | 'large'

export const BREAKPOINT_WIDTH: Record<Exclude<Breakpoint, 'compact'>, number> = {
  medium: 600,
  expanded: 840,
  large: 1200,
}

export const getLayoutScale = (): number => {
  const { width, height } = windowSizeTools.getSize()
  const shortestEdge = Math.min(width, height)
  if (!shortestEdge) return 1
  return Math.pow(shortestEdge / BASELINE_DP, SCALE_EXPONENT)
}

export const getBreakpoint = (): Breakpoint => {
  const { width } = windowSizeTools.getSize()
  if (!width || width < BREAKPOINT_WIDTH.medium) return 'compact'
  if (width < BREAKPOINT_WIDTH.expanded) return 'medium'
  if (width < BREAKPOINT_WIDTH.large) return 'expanded'
  return 'large'
}

export const getColumnCount = (
  availableWidth: number,
  itemWidth: number,
  gap = 0,
  maxColumns = 6,
): number => {
  if (!availableWidth || !itemWidth) return 1
  const columns = Math.floor((availableWidth + gap) / (itemWidth + gap))
  return Math.min(Math.max(columns, 1), maxColumns)
}
