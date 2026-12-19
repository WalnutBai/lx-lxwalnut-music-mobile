export const createPlaylistDirectoryRefresh = (
  initiallyVisible: boolean,
  refresh: () => Promise<void>,
  delay = 100
) => {
  let visible = initiallyVisible
  let dirty = false
  let running = false
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const schedule = () => {
    if (disposed || !visible || !dirty || running || timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      if (!visible || !dirty) return
      dirty = false
      running = true
      void refresh().finally(() => {
        running = false
        schedule()
      })
    }, delay)
  }

  return {
    markChanged() {
      dirty = true
      schedule()
    },
    setVisible(value: boolean) {
      visible = value
      schedule()
    },
    dispose() {
      disposed = true
      visible = false
      clearTimeout(timer)
    },
  }
}
