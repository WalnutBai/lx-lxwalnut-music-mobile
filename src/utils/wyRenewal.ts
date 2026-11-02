
export interface WyRenewalRequest {
  id: number
  cookie: string
  body: string
}

export interface WyRenewalResult {
  code: number
  musicU: string
  csrf: string
  rawBody: string
}

let renewId = 0
let pending: WyRenewalRequest | null = null
let pendingResolve: ((result: WyRenewalResult) => void) | null = null
let listener: ((req: WyRenewalRequest) => void) | null = null

export const setWyRenewalListener = (next: ((req: WyRenewalRequest) => void) | null) => {
  listener = next
  if (listener && pending) listener(pending)
}

export const completeWyRenewal = (id: number, result: WyRenewalResult) => {
  if (!pending || pending.id !== id) return
  pending = null
  const resolve = pendingResolve
  pendingResolve = null
  resolve?.(result)
}

export const takePendingWyRenewal = (): WyRenewalRequest | null => pending

export const requestWyRenewal = (cookie: string, body: string): Promise<WyRenewalResult> => {
  const req: WyRenewalRequest = { id: ++renewId, cookie, body }
  pending = req
  const promise = new Promise<WyRenewalResult>((resolve) => {
    pendingResolve = resolve
  })
  if (listener) listener(req)
  return promise
}
