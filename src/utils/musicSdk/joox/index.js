import musicSearch from './musicSearch'
import {
  getMusicUrl,
  getLyric,
  getPic,
  getMusicDetailPageUrl,
  fetchActualQualities,
} from './musicDetail'

/**
 * JOOX（joox）内置音源。
 *
 * 与汽水一样，JOOX 不属于 LX.OnlineSource 五源，内置实现始终可用：
 * 没配插件 → 走内置；插件未接管 joox → 走内置。
 * 取流链路是 songId -> 歌曲页 songmid -> music_express vkey -> 直链。
 */
const joox = {
  musicSearch,

  getMusicUrl,
  getLyric,
  getPic,
  getMusicDetailPageUrl,
  fetchActualQualities,
}

export default joox
