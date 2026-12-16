import RNFetchBlob from 'rn-fetch-blob'

const QQ_AUTH_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg'

export const postQQAuth = async (cookie: string, payload: string, query = '') => {
  try {
    // RN's XMLHttpRequest-backed fetch ignores redirect: 'error'.
    const response = await RNFetchBlob.config({ followRedirect: false, timeout: 15000 }).fetch(
      'POST',
      QQ_AUTH_URL + query,
      {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: 'https://y.qq.com',
        Referer: 'https://y.qq.com/',
      },
      payload
    )
    const statusCode = response.info().status
    return { statusCode, body: statusCode === 200 ? await response.json() : undefined }
  } catch {
    throw new Error('QQ音乐认证请求失败')
  }
}
