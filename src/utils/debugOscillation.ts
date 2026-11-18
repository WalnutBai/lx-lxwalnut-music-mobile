/*
  Temporary oscillation probe (2026-11-13).
  Prefix is unique so the whole probe can be removed with one grep:
    grep -rn "DEBUG-osc" src
*/

const PREFIX = '[DEBUG-osc]'

const recentCalls: number[] = []

const OSCILLATION_WINDOW_MS = 5000
const OSCILLATION_LIMIT = 8

export const oscLog = (tag: string, data?: Record<string, unknown>): void => {
  if (data) {
    console.warn(`${PREFIX} ${tag} ${JSON.stringify(data)}`)
  } else {
    console.warn(`${PREFIX} ${tag}`)
  }
}

export const oscLogSize = (
  tag: string,
  width: number,
  height: number,
  extra?: Record<string, unknown>
): void => {
  const now = Date.now()
  recentCalls.push(now)
  while (recentCalls.length && now - recentCalls[0] > OSCILLATION_WINDOW_MS) recentCalls.shift()

  const ratio = height ? width / height : 0
  const payload: Record<string, unknown> = {
    width,
    height,
    ratio: Number(ratio.toFixed(4)),
    horizontal12: ratio > 1.2,
    changesIn5s: recentCalls.length,
    ...extra,
  }
  console.warn(`${PREFIX} ${tag} ${JSON.stringify(payload)}`)

  if (recentCalls.length >= OSCILLATION_LIMIT) {
    console.warn(
      `${PREFIX} OSCILLATION-DETECTED size changed ${recentCalls.length} times in ${OSCILLATION_WINDOW_MS}ms`
    )
  }
}
