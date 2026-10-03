import { httpFetch } from '../../../request'

/**
 * 创建一个适用于MG的Http请求
 * @param {*} url
 * @param {*} options
 * @param {*} retryNum
 */
export const createHttpFetch = async (url, options, retryNum = 0) => {
  if (retryNum > 2) throw new Error('try max num')
  let result
  try {
    result = await httpFetch(url, options).promise
  } catch (err) {
    console.error(`[MIGU] event=http_request_error url=${url} retryNum=${retryNum}`, err?.stack ?? (err instanceof Error ? err.message : err))
    return createHttpFetch(url, options, ++retryNum)
  }
  const returnCode = result.body.code !== undefined
    ? result.body.code
    : result.body.returnCode !== undefined
      ? result.body.returnCode
      : result.body.code
  if (result.statusCode !== 200 || returnCode !== '000000') {
    console.log(`[MIGU] event=http_retry url=${url} statusCode=${result.statusCode} returnCode=${returnCode ?? 'undefined'} retryNum=${retryNum} body=${JSON.stringify(result.body)}`)
    return createHttpFetch(url, options, ++retryNum)
  }
  if (result.body.data) return result.body.data
  return result.body
}
