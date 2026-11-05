let transitioning = false

export const setDrawerTransitioning = (next: boolean): void => {
  if (next === transitioning) return
  transitioning = next
}
