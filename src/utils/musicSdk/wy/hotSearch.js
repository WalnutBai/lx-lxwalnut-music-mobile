import { httpFetch } from '../../request'
import { weapi } from './utils/crypto'

export default {
  async getList() {
    const request = httpFetch('https://music.163.com/weapi/hotsearchlist/get', {
      method: 'post',
      headers: {
        Referer: 'https://music.163.com/',
      },
      form: weapi({}),
    })
    const { body, statusCode } = await request.promise
    if (statusCode !== 200 || body.code !== 200) throw new Error('获取网易热搜词失败')
    const list = (body.data || []).map((item) => item.searchWord).filter(Boolean)
    return { source: 'wy', list }
  },
}
