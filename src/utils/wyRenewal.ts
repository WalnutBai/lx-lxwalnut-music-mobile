/**
 * 网易票据续期的 WebView 桥接队列。
 *
 * 背景：/weapi/login/token/refresh（发新凭证的敏感接口）会按客户端传输指纹拦截请求——
 * App 网络层（okhttp）直发一律被拒（400/301），而浏览器环境放行（PC 实测：设备请求原样重放成功）。
 * 因此续期请求必须由隐藏 WebView 的浏览器栈发出，轮换后的新票据会写入 WebView 的 Cookie 存储，
 * 再用 CookieManager 读回并走 wy-cookie-set 持久化链路。
 */

import { log } from '@/utils/log'

export interface WyRenewalRequest {
  id: number
  /** 当前完整 CK（先写入 WebView Cookie 存储 再发请求） */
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
  log.info('[登录][网易]WebView 队列', { event: l ? 'listener 注册' : 'listener 注销' })
  listener = l
  if (l && pending) {
    log.info('[登录][网易]WebView 队列', { event: '补发排队请求', id: pending.id })
    l(pending)
  }
}

/** 取走当前排队中的请求（组件挂载时同步调用，与 listener 二选一即可） */
export const takePendingWyRenewal = (): WyRenewalRequest | null => pending

export const requestWyRenewal = (cookie: string, body: string): Promise<WyRenewalResult> => {
  const req: WyRenewalRequest = { id: ++renewId, cookie, body }
  pending = req
  log.info('[登录][网易]WebView 队列', {
    event: '收到续期请求',
    id: req.id,
    cookieLength: cookie.length,
    bodyLength: body.length,
    hasListener: Boolean(listener),
  })
  const promise = new Promise<WyRenewalResult>((res) => {
    pendingResolve = res
  })
  if (listener) listener(req)
  else log.error('[登录][网易]WebView 队列', { event: '无 listener，请求挂起等待组件挂载', id: req.id })
  return promise
}

export const completeWyRenewal = (reqId: number, result: WyRenewalResult) => {
  log.info('[登录][网易]WebView 队列', { event: '完成回调', id: reqId, code: result.code })
  if (pending?.id !== reqId || !pendingResolve) {
    log.warn('[登录][网易]WebView 队列', {
      event: '完成回调被忽略（id 不匹配或已无挂起请求）',
      reqId,
      pendingId: pending?.id ?? null,
    })
    return
  }
  pending = null
  const resolve = pendingResolve
  pendingResolve = null
  resolve(result)
}
