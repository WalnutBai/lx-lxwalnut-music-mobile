// import needle from 'needle'
// import progress from 'request-progress'
import BackgroundTimer from 'react-native-background-timer'
import { requestMsg } from './message'
import { bHh } from './musicSdk/options'
import { deflateRaw } from 'pako'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'

// Report HTTP failures without console.error.
// react-native-exception-handler wraps console.error and feeds the first argument back into the
// global JS exception handler, which produces bogus crash records such as
// {"type":"Non-fatal JS exception","name":"(string 被抛出)"} with no stack. See errorHandle.ts.
// Persistence goes through log.error (error.log, exportable by the user);
// dev builds additionally mirror the message to console.log (no crash reporting triggered).
const reportHttpError = (message) => {
  log.error(message)
  if (__DEV__) console.log(message)
}

const defaultHeaders = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
}
// var proxyUrl = "http://" + user + ":" + password + "@" + host + ":" + port;
// var proxiedRequest = request.defaults({'proxy': proxyUrl});

/**
 * 业务成功码白名单。
 * 各平台把「成功」写在自己的响应体 `code` 里：网易云 200、QQ 0、酷狗 1、咪咕 0、B 站 0。
 * 不在这个集合里的 code 一律当成「业务失败」，打一条紧凑的失败日志（只含 code + 语义标签，
 * 不再 dump 整份响应体）。
 */
const SUCCESS_CODES = [0, 1, 200]

/**
 * 判断响应体是不是一份「看起来失败了」的载荷。
 *
 * ⚠️ 为什么需要它：这一层只能看到 HTTP 状态码。歌单/搜索的失败**大量发生在 200 OK 之内** ——
 * 例如网易云歌单详情用的是 `/api/linux/forward`，服务端会返回 200 但 body.code=401/-447，
 * 而 SDK 侧拿到非成功码后只会「静默重试 3 次然后抛 `try max num`」，
 * 真正的原因（statusCode / body.code / body.message）被整个丢掉。
 * 所以这里主动把「HTTP 200 但业务码不对」这一档也打出来。2026-09-19。
 *
 * @returns {boolean} true = 需要打日志（非对象/非 JSON、或 code 不在成功白名单里）
 */
const isFailedBody = (body) => {
  // 解析失败时 body 还是原始字符串（HTML 错误页 / 风控页 / 空响应）。
  // 非空字符串才值得报 —— 空字符串多为 HEAD 探针或本来就无体，报了纯噪音。
  if (typeof body === 'string') return body.trim().length > 0
  if (body == null) return false
  if (typeof body !== 'object') return false
  if (Array.isArray(body)) return false
  const code = body.code
  if (code === undefined || code === null) return false
  const n = Number(code)
  if (!Number.isFinite(n)) return false
  return !SUCCESS_CODES.includes(n)
}

/**
 * 请求体可能是字符串（已序列化的 JSON / form），也可能是对象（各 SDK 直接传的 `body: {...}`，
 * 因为 handleRequestData 用的是解构后的局部副本，不会把序列化结果写回调用方的 options）。
 * 直接拼进模板串会变成 `[object Object]`，所以这里统一序列化一次。
 * 字符串截断到 500 字符：加密接口（酷我 bang_info 等）的密文响应是 URL 编码长串，
 * 还有 HTML 风控页，全量打进日志就是几千行的噪音，保留前缀足够定位。
 */
const LOG_BODY_MAX = 500
const bodyForLog = (body) => {
  const str = typeof body === 'string' ? body : (() => {
    try {
      return JSON.stringify(body)
    } catch (err) {
      return String(body)
    }
  })()
  return str.length > LOG_BODY_MAX
    ? `${str.slice(0, LOG_BODY_MAX)}…(截断，共 ${str.length} 字符)`
    : str
}

/**
 * 业务失败日志的紧凑版：只抽诊断必需字段，丢掉 677 字符的风控令牌噪声。
 * 原实现 `完整响应=${bodyForLog(resp.body)}` 会把 verifyUrl/verifyToken/sign/params
 * 全打出来，每条几百字符、撞风控时成段刷屏。
 * 这里改为：code + 已知码的语义标签 +（有的话）verifyType/blockText，主动省略巨型 url/token。
 */
const BUSINESS_FAIL_LABELS = {
  [-462]: '网易云 IP 风控/人机验证（需换网络或登录验证）',
}
const formatBusinessFail = (body) => {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return bodyForLog(body)
  }
  const code = body.code
  const label = code != null && BUSINESS_FAIL_LABELS[Number(code)]
    ? ` ${BUSINESS_FAIL_LABELS[Number(code)]}`
    : ''
  const parts = [`code=${code}${label}`]
  const data = body.data && typeof body.data === 'object' ? body.data : null
  if (data) {
    if (data.verifyType != null) parts.push(`verifyType=${data.verifyType}`)
    if (data.blockText != null) parts.push(`blockText=${data.blockText}`)
  } else if (body.message != null) {
    parts.push(`message=${body.message}`)
  }
  return parts.join(' ')
}

/**
 * Automatic retry on request timeout
 * @param {*} url
 * @param {*} options
 */
export const httpFetch = (url, options = { method: 'get' }) => {
  const method = String(options.method || 'get').toUpperCase()
  const startedAt = Date.now()
  const requestObj = fetchData(url, options)
  return {
    promise: requestObj.request.then(
      (resp) => {
        const costMs = Date.now() - startedAt
        if (resp.statusCode !== 200) {
          reportHttpError(
            `[HTTP ${method} ${url}] failed event=http_status_invalid status=${resp.statusCode} status_text=${
              resp.statusMessage
            } cost_ms=${costMs} response=${options.binary ? '[binary]' : bodyForLog(resp.body)}`
          )
        } else if (!options.binary && !options.skipBusinessCheck && isFailedBody(resp.body)) {
          reportHttpError(
            `[HTTP ${method} ${url}] failed event=business_code_invalid detail=${formatBusinessFail(
              resp.body
            )}`
          )
        }
        return resp
      },
      (err) => {
        reportHttpError(
          `[HTTP ${method} ${url}] failed event=request_error cost_ms=${
            Date.now() - startedAt
          }ms name=${err?.name} message=${err?.message} stack=${err?.stack}`
        )
        switch (err.message) {
          case 'socket hang up':
            return Promise.reject(new Error(requestMsg.unachievable))
          case 'Aborted':
            return Promise.reject(new Error(requestMsg.timeout))
          case 'Network request failed':
            return Promise.reject(new Error(requestMsg.notConnectNetwork))
          default:
            return Promise.reject(err)
        }
      }
    ),
    cancelHttp() {
      requestObj.abort()
    },
  }
}

/**
 * HTTP GET request
 * @param {*} url URL address
 * @param {*} options options
 * @param {*} callback callback
 * @return {Number} index for canceling request
 */
export const httpGet = (url, options, callback) => {
  if (typeof options === 'function') {
    callback = options
    options = {}
  }
  const requestObj = fetchData(url, { ...options, method: 'get' })
  requestObj.request
    .then((resp) => {
      callback(null, resp, resp.body)
    })
    .catch((err) => {
      // 回调式请求的错误已通过 callback 交给调用方处理；AbortError（超时/主动中止）
      // 属预期行为（如启动时的代理探测），不上报 crash report。
      if (err?.name !== 'AbortError') {
        reportHttpError(
          `[HTTP GET ${url}] failed event=request_error_callback name=${err?.name} message=${err?.message} stack=${err?.stack}`
        )
      }
      callback(err, null, null)
    })

  return () => {
    requestObj.abort()
  }
}

/*
const fetchWithTimeout = (resource, options) => {
  const { timeout = 8000 } = options

  const controller = new global.AbortController()
  const id = BackgroundTimer.setTimeout(() => controller.abort(), timeout)

  return {
    request: global.fetch(resource, {
      ...options,
      signal: controller.signal,
    }).then(response => {
      BackgroundTimer.clearTimeout(id)
      return response
    }),
    abort() {
      controller.abort()
    },
  }
} */

const handleDeflateRaw = (data) =>
  new Promise((resolve, reject) => {
    resolve(Buffer.from(deflateRaw(data)))
    // deflateRaw(data, (err, buf) => {
    //   if (err) return reject(err)
    //   resolve(buf)
    // })
  })

const regx = /(?:\d\w)+/g

const handleRequestData = async (
  url,
  { method = 'get', headers = {}, format = 'json', cache = 'no-store', params, ...options }
) => {
  // console.log(url, options)
  headers = Object.assign(
    {
      Accept: 'application/json',
    },
    headers
  )
  if (url.includes('music.163.com')) {
    if (!headers.cookie) headers.cookie = settingState.setting['common.wy_cookie']
  } else if (url.includes('y.qq.com')) {
    if (!headers.cookie) headers.cookie = settingState.setting['common.tx_cookie']
  }
  options.cache = cache

  if (params && Object.keys(params).length > 0) {
    const searchParams = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.append(key, value)
      }
    }
    const queryString = searchParams.toString()
    if (queryString) {
      url += (url.includes('?') ? '&' : '?') + queryString
    }
  }

  if (method.toLocaleLowerCase() === 'post' && !headers['Content-Type']) {
    if (options.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      const formBody = []
      for (let [key, value] of Object.entries(options.form)) {
        let encodedKey = encodeURIComponent(key)
        let encodedValue = encodeURIComponent(value)
        formBody.push(`${encodedKey}=${encodedValue}`)
      }
      options.body = formBody.join('&')
      delete options.form
    } else if (options.formData) {
      headers['Content-Type'] = 'multipart/form-data'
      const formBody = []
      for (let [key, value] of Object.entries(options.formData)) {
        let encodedKey = encodeURIComponent(key)
        let encodedValue = encodeURIComponent(value)
        formBody.push(`${encodedKey}=${encodedValue}`)
      }
      options.body = options.formData
      delete options.formData
    } else {
      headers['Content-Type'] = 'application/json'
    }
  }
  if (headers['Content-Type'] === 'application/json' && options.body) {
    options.body = JSON.stringify(options.body)
  }
  if (headers[bHh]) {
    let s = Buffer.from(bHh, 'hex').toString()
    s = s.replace(s.substr(-1), '')
    s = Buffer.from(s, 'base64').toString()
    const v = process.versions.app
      .split('-')[0]
      .split('.')
      .map((n) => (n.length < 3 ? n.padStart(3, '0') : n))
      .join('')
    const v2 = process.versions.app.split('-')[1] || ''
    headers[s] =
      !s ||
      `${(await handleDeflateRaw(Buffer.from(JSON.stringify(`${url}${v}`.match(regx), null, 1).concat(v)).toString('base64'))).toString('hex')}&${parseInt(v)}${v2}`
    delete headers[bHh]
  }

  const finalOptions = {
    ...options,
    method,
    headers: Object.assign({}, defaultHeaders, headers),
    url,
  }

  return finalOptions
}

// https://stackoverflow.com/a/64945178
const blobToBuffer = (blob) => {
  return new Promise((resolve, reject) => {
    const reader = new global.FileReader()
    reader.onerror = reject
    reader.onload = () => {
      resolve(Buffer.from(reader.result))
    }
    reader.readAsArrayBuffer(blob)
  })
}

const MAX_RESPONSE_SIZE = 10 * 1024 * 1024

const getResponseContentLength = (response) => {
  const headerValue = response.headers?.get?.('content-length')
  if (headerValue) return parseInt(headerValue, 10)
  const headerMap = response.headers?.map ?? {}
  const headerKey = Object.keys(headerMap).find((key) => key.toLowerCase() === 'content-length')
  return headerKey ? parseInt(headerMap[headerKey], 10) : 0
}

const assertResponseSize = (response, controller) => {
  const contentLength = getResponseContentLength(response)
  if (contentLength > MAX_RESPONSE_SIZE) {
    controller.abort()
    throw new Error(`Response too large: ${(contentLength / 1024 / 1024).toFixed(1)}MB`)
  }
}

const fetchData = (url, { timeout = 15000, ...options }) => {
  const controller = new global.AbortController()
  let id = BackgroundTimer.setTimeout(() => {
    id = null
    controller.abort()
  }, timeout)

  return {
    request: handleRequestData(url, options).then((processedOptions) => {
      const finalUrl = processedOptions.url || url
      delete processedOptions.url
      return global
        .fetch(finalUrl, {
          ...processedOptions,
          signal: controller.signal,
        })
        .then((resp) => {
          assertResponseSize(resp, controller)
          return (options.binary ? resp.blob() : resp.text()).then((text) => ({
            headers: resp.headers.map,
            body: text,
            statusCode: resp.status,
            statusMessage: resp.statusText,
            url: resp.url,
            ok: resp.ok,
          }))
        })
        .then((resp) => {
          if (options.binary) {
            return blobToBuffer(resp.body).then((buffer) => {
              resp.body = buffer
              return resp
            })
          }
          // 跳过二进制响应（如 favicon.ico）：包含 null 字节的字符串不可能是合法 JSON
          if (typeof resp.body === 'string' && resp.body.includes('\0')) {
            return resp
          }
          try {
            const parsedBody = JSON.parse(resp.body)
            if (parsedBody?.code === 301 && url.includes('music.163.com')) {
              throw new Error('登录状态已过期')
            }
            if (parsedBody?.code === 1000 && url.includes('y.qq.com')) {
              throw new Error('登录状态已过期')
            }
            resp.body = parsedBody
          } catch (error) {
            if (error.message.startsWith('登录状态已过期')) throw error
            // ⚠️ 以前这里**静默吞掉**解析失败：resp.body 保持字符串，下游 SDK 拿
            // `body.code` 只会得到 undefined，最后抛一个毫无信息量的错（如 wy 的
            // `try max num`），于是「歌单/搜索加载失败」永远查不出原因。
            // 现在把原始响应打出来 —— 服务端返回 HTML 错误页 / 风控页 / 空响应都看得见。
            // ⚠️ skipBusinessCheck（加密接口）跳过：响应是密文，parse 失败是预期路径，
            // SDK 层会自行解密；且必须用 bodyForLog 截断，否则密文/风控页满屏刷日志。
            if (!options.skipBusinessCheck) {
              reportHttpError(
                `[HTTP ${url}] failed event=response_not_json parse_error=${
                  error?.message
                } response=${bodyForLog(resp.body)}`
              )
            }
          }
          return resp
        })
        .finally(() => {
          if (id != null) BackgroundTimer.clearTimeout(id)
        })
    }),
    abort() {
      controller.abort()
    },
  }
}

export const checkUrl = async (url, options = {}) => {
  return fetchData(url, { method: 'head', ...options }).request.then((resp) => {
    if (resp.statusCode === 200) {
      return Promise.resolve()
    }
    throw new Error(resp.statusCode)
  })
}
