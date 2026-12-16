export type PlaylistPlatform = 'wy' | 'tx' | 'kg'

export type PlaylistRead =
  | 'playlists'
  | 'qq-created'
  | 'qq-collected'
  | 'likes'
  | 'albums'
  | 'artists'
  | 'identity'

export const createPlaylistRequests = () => {
  type Request = { version: number; partial: boolean; task?: Promise<void> }
  const active = new Map<string, Request>()

  const invalidate = (source: PlaylistPlatform, version: number, read?: PlaylistRead) => {
    if (read) {
      const key = source + ':' + read
      if (active.get(key)?.version === version) active.delete(key)
      return
    }
    for (const [key, request] of active) {
      if (key.startsWith(source + ':') && request.version === version) active.delete(key)
    }
  }

  const refresh = <T>(
    source: PlaylistPlatform,
    version: number,
    isCurrent: () => boolean,
    load: (isFresh: () => boolean) => Promise<T>,
    commit: (data: T) => void,
    read: PlaylistRead = 'playlists',
    partial = false
  ): Promise<void> => {
    if (!isCurrent()) return Promise.resolve()
    const key = source + ':' + read
    const existing = active.get(key)
    // A full refresh also satisfies a partial preload, but not the reverse.
    if (existing?.version === version && existing.task && (partial || !existing.partial))
      return existing.task
    const request: Request = { version, partial }
    const isFresh = () => active.get(key) === request && isCurrent()
    const task = Promise.resolve()
      .then(async () => {
        if (!isFresh()) return
        const data = await load(isFresh)
        if (isFresh()) commit(data)
      })
      .catch((error: unknown) => {
        if (isFresh()) throw error
      })
      .finally(() => {
        if (active.get(key) === request) active.delete(key)
      })
    request.task = task
    active.set(key, request)
    return task
  }
  return { refresh, invalidate }
}

export const playlistRequests = createPlaylistRequests()
