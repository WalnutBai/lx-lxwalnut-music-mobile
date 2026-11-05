let transitioning = false

export const setSlideUpPanelTransitioning = (next: boolean): void => {
  if (next === transitioning) return
  transitioning = next
}
