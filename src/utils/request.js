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

const SUCCESS_CODES = [0, 1, 200]

const isFailedBody = (body) => {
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
  const { silent = false, ...requestOptions } = options
  const requestObj = fetchData(url, { ...requestOptions, method: 'get' })
  requestObj.request
    .then((resp) => {
      callback(null, resp, resp.body)
    })
    .catch((err) => {
      if (err?.name !== 'AbortError' && !silent) {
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
