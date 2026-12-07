import { createHttpFetch } from './util'

// Search suggestions for Kugou. Ported from Q-music (android) 0.4.43.
// Endpoint verified reachable 2026-12-02: the response is
// { error_code: 0, data: [{ RecordDatas: [{ HintInfo }, ...] }] } and the local
// createHttpFetch() unwraps `body.data`, so we read from `body[0].RecordDatas`.
export default {
  requestObj: null,
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
  },
  tipSearchBySong(str) {
    this.cancelTipSearch()
    this.requestObj = createHttpFetch(
      `https://searchtip.kugou.com/getSearchTip?MusicTipCount=10&keyword=${encodeURIComponent(str)}`,
      {
        headers: {
          referer: 'https://www.kugou.com/',
        },
      }
    )
    return this.requestObj.then((body) => body?.[0]?.RecordDatas ?? [])
  },
  handleResult(rawData) {
    return (rawData || []).map((info) => info.HintInfo)
  },
  async search(str) {
    return this.tipSearchBySong(str).then((result) => this.handleResult(result))
  },
}
