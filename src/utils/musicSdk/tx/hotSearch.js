import { signRequest } from './utils'
import { getComm } from './utils/common'

export default {
  async getList() {
    const { body, statusCode } = await signRequest({
      comm: getComm(),
      req: {
        module: 'music.musicsearch.HotkeyService',
        method: 'GetHotkeyForQQMusicMobile',
        param: {
          search_id: `${Date.now()}`,
        },
      },
    })
    if (statusCode !== 200 || body.code !== 0 || body.req?.code !== 0) {
      throw new Error('获取 QQ 热搜词失败')
    }
    const list = (body.req?.data?.vec_hotkey || [])
      .map((item) => item.query || item.title)
      .filter(Boolean)
    return { source: 'tx', list }
  },
}
