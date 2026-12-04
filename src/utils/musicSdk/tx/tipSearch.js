import { httpFetch } from '../../request'

// Search suggestions for QQ Music. Ported from Q-music (android) 0.4.43, which
// in turn follows the LX Music smartbox endpoint. Endpoint verified reachable
// 2026-12-02; returns `data.song.itemlist` with { name, singer } entries.
export default {
  requestObj: null,
  tipSearch(str) {
    this.cancelTipSearch()
    this.requestObj = httpFetch(
      `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?is_xml=0&format=json&key=${encodeURIComponent(str)}&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq&needNewCode=0`,
      {
        headers: {
          Referer: 'https://y.qq.com/portal/player.html',
        },
      }
    )
    return this.requestObj.promise.then(({ statusCode, body }) => {
      if (statusCode != 200 || body.code != 0) return Promise.reject(new Error('请求失败'))
      return body.data
    })
  },
  handleResult(rawData) {
    return (rawData || []).map((info) => `${info.name} - ${info.singer}`)
  },
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
  },
  async search(str) {
    return this.tipSearch(str).then((result) => this.handleResult(result.song?.itemlist))
  },
}
