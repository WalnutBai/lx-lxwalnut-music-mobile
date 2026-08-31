import CryptoJS from 'crypto-js'
import { httpFetch } from '../../request'
import { decodeName } from '../../index'
import { buildHeaders, SIGN_SALT } from './utils/shared'

export default {
  _requestObj: null,
  async getList() {
    if (this._requestObj) this._requestObj.cancelHttp()
    const clienttime = Math.floor(Date.now() / 1000)
    const params = {
      appid: '1005',
      clienttime,
      clientver: '20489',
      dfid: '-',
      mid: 'test_mid_123456',
      navid: 1,
      plat: 2,
      uuid: '-',
    }
    const paramsString = Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join('')
    const signature = CryptoJS.MD5(
      CryptoJS.enc.Utf8.parse(`${SIGN_SALT}${paramsString}${SIGN_SALT}`)
    ).toString(CryptoJS.enc.Hex)
    const query = Object.keys(params)
      .sort()
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
      .join('&')
    this._requestObj = httpFetch(
      `https://gateway.kugou.com/api/v3/search/hot_tab?${query}&signature=${signature}`,
      {
        method: 'get',
        cache: 'default',
        headers: {
          ...buildHeaders(),
          dfid: params.dfid,
          mid: params.mid,
          clienttime: String(clienttime),
          'x-router': 'msearch.kugou.com',
        },
      }
    )
    const { body, statusCode } = await this._requestObj.promise
    if (statusCode !== 200 || body.status !== 1 || body.errcode !== 0) {
      throw new Error('获取酷狗热搜词失败')
    }
    const list = []
    for (const group of body.data?.list || []) {
      for (const item of group.keywords || []) {
        if (item.keyword) list.push(decodeName(item.keyword))
      }
    }
    return { source: 'kg', list }
  },
}
