/**
 * 汽水音乐歌词
 *
 * 通过 api.qishui.com/luna/pc/track_v2 获取
 * 歌词在 track_v2 响应的 lyric.content 字段中
 */

import { getTrackDetail } from './util'

const getLyric = (songInfo) => {
  // 兼容：搜索结果经 toNewMusicInfo 转换后 songmid 会丢失，仅剩 meta.songId
  const trackId = songInfo.songmid || songInfo.meta?.songId || songInfo.songId
  console.log('[qs/lyric] getLyric 被调用')
  console.log('[qs/lyric] trackId:', trackId)

  const p = getTrackDetail(trackId)
    .then((detail) => {
      console.log(
        '[qs/lyric] 歌词长度:',
        detail.lyric.length,
        '翻译长度:',
        detail.translated.length
      )
      return {
        lyric: detail.lyric,
        tlyric: detail.translated,
        rlyric: '',
        lxlyric: '',
      }
    })
    .catch((err) => {
      console.error('[qs/lyric] 获取歌词失败:', err.message)
      return {
        lyric: '',
        tlyric: '',
        rlyric: '',
        lxlyric: '',
      }
    })

  return {
    promise: p,
    cancelHttp: () => {},
  }
}

export default { getLyric }
