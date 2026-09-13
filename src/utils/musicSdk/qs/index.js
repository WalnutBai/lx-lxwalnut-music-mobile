/**
 * 汽水音乐 SDK 入口
 *
 * 音源：抖音曲库（汽水音乐）
 * 接口：api.qishui.com（web 模式，无需登录）
 * 支持搜索、播放、歌词、歌单导入
 */

import musicSearch from './musicSearch'
import musicUrl from './musicUrl'
import lyric from './lyric'
import songList from './songList'
import { assertQishuiEnabled, isQishuiEnabled } from '@/core/qishui'
import { resolveUserApiAdapter } from '@/core/userApi'
export { getQsAudioDuration } from './util'

const qs = {
  musicSearch,
  songList,

  /**
   * 获取播放链接
   * @param {Object} songInfo 歌曲信息（需含 songmid）
   * @param {String} type 音质：128k / 320k
   */
  getMusicUrl(songInfo, type) {
    assertQishuiEnabled('qs')
    const adapter = resolveUserApiAdapter('qs').adapter
    return adapter?.getMusicUrl
      ? adapter.getMusicUrl(songInfo, type)
      : musicUrl.getMusicUrl(songInfo, type)
  },

  /**
   * 获取歌词
   * @param {Object} songInfo 歌曲信息（需含 songmid）
   */
  getLyric(songInfo) {
    assertQishuiEnabled('qs')
    const adapter = resolveUserApiAdapter('qs').adapter
    return adapter?.getLyric ? adapter.getLyric(songInfo) : lyric.getLyric(songInfo)
  },

  /**
   * 获取封面图（从搜索结果的 img 字段获取）
   */
  getPic(songInfo) {
    assertQishuiEnabled('qs')
    const adapter = resolveUserApiAdapter('qs').adapter
    return adapter?.getPic
      ? adapter.getPic(songInfo)
      : {
          promise: Promise.resolve(songInfo.img || ''),
          cancelHttp: () => {},
        }
  },

  /**
   * 获取歌曲详情页 URL
   */
  getMusicDetailPageUrl(songInfo) {
    if (!isQishuiEnabled()) return ''
    return `https://qishui.douyucdn.cn/song/${songInfo.songmid}`
  },
}

export default qs
