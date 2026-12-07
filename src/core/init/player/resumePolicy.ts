export const resolveSavedTrackIndex = (
  list: ReadonlyArray<{ id: string }>,
  info: { index: number; musicId?: string | null }
): number => {
  if (info.musicId) return list.findIndex(({ id }) => id === info.musicId)
  return list[info.index] ? info.index : -1
}
