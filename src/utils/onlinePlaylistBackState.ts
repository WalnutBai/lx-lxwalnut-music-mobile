type BackHandler = () => boolean

interface RegisteredHandler {
  priority: number
  handler: BackHandler
}

const handlers = new Map<string, RegisteredHandler>()

export const registerOnlinePlaylistBackHandler = (
  key: string,
  priority: number,
  handler: BackHandler
) => {
  handlers.set(key, { priority, handler })
  return () => {
    if (handlers.get(key)?.handler === handler) handlers.delete(key)
  }
}

export const consumeOnlinePlaylistBack = () => {
  const currentHandlers = Array.from(handlers.values()).sort(
    (left, right) => right.priority - left.priority
  )
  for (const { handler } of currentHandlers) {
    if (handler()) return true
  }
  return false
}
