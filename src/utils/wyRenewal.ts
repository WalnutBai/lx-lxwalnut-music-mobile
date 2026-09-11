/**
 * 网易票据续期的 WebView 桥接队列。
 *
 * 背景：/weapi/login/token/refresh（发新凭证的敏感接口）会按客户端传输指纹拦截请求——
 * App 网络层（okhttp）直发一律被拒（400/301），而浏览器环境放行（PC 实测：设备请求原样重放成功）。
 * 因此续期请求必须由隐藏 WebView 的浏览器栈发出，轮换后的新票据会写入 WebView 的 Cookie 存储，
 * 再用 CookieManager 读回并走 wy-cookie-set 持久化链路。
 */

export interface WyRenewalRequest {
  id: number
  /** 当前完整 CK（先写入 WebView Cookie 存储再发请求） */
  cookie: string
  /** weapi 表单体（params/encSecKey 已 URL 编码），由 RN 侧计算 */
  body: string
}

export interface WyRenewalResult {
  /** 响应 JSON 的 code（200 = 续期成功） */
  code: number
  /** 轮换后的新 MUSIC_U（来自 WebView Cookie 存储） */
  musicU: string
  /** 轮换后的新 __csrf */
  csrf: string
  /** 原始响应体 */
  rawBody: string
}

let renewId = 0
let pending: WyRenewalRequest | null = null
let pendingResolve: ((result: WyRenewalResult) => void) | null = null
let listener: ((req: WyRenewalRequest) => void) | null = null

/** 由 WyRenewalManager 注册；注册时会补发排队中的请求（处理「请求先于组件挂载」的启动时序） */
export const setWyRenewalListener = (l: ((req: WyRenewalRequest) => void) | null) => {
  listener = l
  if (l && pending) l(pending)
}

/** 取走当前排队中的请求（组件挂载时同步调用，与 listener 二选一即可） */
export const takePendingWyRenewal = (): WyRenewalRequest | null => pending

export const requestWyRenewal = (cookie: string, body: string): Promise<WyRenewalResult> => {
  const req: WyRenewalRequest = { id: ++renewId, cookie, body }
  pending = req
  const promise = new Promise<WyRenewalResult>((res) => {
    pendingResolve = res
  })
  listener?.(req)
  return promise
}

export const completeWyRenewal = (reqId: number, result: WyRenewalResult) => {
  if (pending?.id !== reqId || !pendingResolve) return
  pending = null
  const resolve = pendingResolve
  pendingResolve = null
  resolve(result)
}
