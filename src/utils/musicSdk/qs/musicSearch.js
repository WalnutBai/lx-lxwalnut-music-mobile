/**
 * 汽水音乐搜索
 *
 * 真实端点（免登录即可搜索）：
 *   GET https://api.qishui.com/luna/pc/search/track
 *      ?q=关键词&cursor=分页偏移&search_method=input&aid=386088&device_platform=web&channel=pc_web
 *
 * 参考实现：go-music-dl 依赖的 music-lib/soda（Search 方法）
 * 返回结构：result_groups[0].data[].entity.track
 */

import { qsAndroidSearch } from './util'
import { assertQishuiEnabled } from '@/core/qishui'

// 汽水搜索每次固定返回 20 条，cursor 以 20 为步长翻页
const WEB_PAGE_SIZE = 20

const formatPlayTime = (seconds) => {
  if (!seconds || seconds < 0) return '00:00'
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}
// 构建封面（参照 music-lib/soda 的 sodaBuildImageURL）
const buildCoverUrl = (image) => {
  if (!image || !Array.isArray(image.urls) || image.urls.length === 0) return ''
  let cover = (image.urls[0] || '').trim()
  const uri = (image.uri || '').trim()
  if (uri && !cover.includes(uri)) cover += uri
  if (cover && !cover.includes('~')) cover += '~c5_375x375.jpg'
  return cover
}

// 由 bit_rates 推导出 lx 的音质列表（找不到则给默认 128k）
export const buildTypes = (bitRates) => {
  const QUALITY_MAP = {
    standard: '128k',
    medium: '128k',
    high: '320k',
    higher: '320k',
    highest: '320k',
    lossless: 'flac',
    hi_res: 'hires',
  }
  const types = []
  const _types = {}
  if (Array.isArray(bitRates) && bitRates.length) {
    for (const br of bitRates) {
      const q = QUALITY_MAP[br.quality] || br.quality
      if (!q) continue
      const size = br.size ? `${(br.size / 1048576).toFixed(1)}MB` : '-'
      if (_types[q]) {
        _types[q] = { size }
        continue
      }
      types.push({ type: q, size })
      _types[q] = { size }
    }
  }
  if (types.length === 0) {
    types.push({ type: '128k', size: '-' })
    _types['128k'] = { size: '-' }
  }
  return { types, _types }
}

// 把汽水搜索响应解析成 lx 歌曲列表
const parseSearchResponse = (data) => {
  const groups = data?.result_groups
  const items = Array.isArray(groups) && groups.length > 0 ? groups[0]?.data || [] : []
  console.log('[QS Search] parse', {
    responseKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    groupCount: Array.isArray(groups) ? groups.length : 0,
    itemCount: Array.isArray(items) ? items.length : 0,
  })
  if (!Array.isArray(groups) || groups.length === 0) return []
  const list = []
  for (const item of items) {
    const track = item?.entity?.track
    if (!track || !track.id) continue

    const artists = (track.artists || []).map((a) => ({ id: '', name: a.name || '' }))
    const singer =
      artists
        .map((a) => a.name)
        .filter(Boolean)
        .join(' / ') || '未知歌手'
    const durationSec =
      track.duration > 1000 ? Math.round(track.duration / 1000) : track.duration || 0
    const cover = buildCoverUrl(track.album?.url_cover)
    const albumName = track.album?.name || ''
    const trackId = String(track.id)
    const { types, _types } = buildTypes(track.bit_rates)

    list.push({
      id: `qs_${trackId}`,
      songmid: trackId,
      songId: trackId,
      source: 'qs',
      name: track.name || '',
      singer,
      artists,
      albumName,
      albumId: track.album?.id || '',
      albumMid: track.album?.id || '',
      img: cover,
      interval: formatPlayTime(durationSec),
      vid: track.vid || '',
      types,
      _types,
      typeUrl: {},
      // 兼容 getMusicUrl / lyric（它们读 songmid；toNewMusicInfo 转换后仅留 meta.songId）
      meta: {
        songId: trackId,
        albumName,
        picUrl: cover,
        qualitys: types,
        _qualitys: _types,
      },
    })
  }
  return list
}

export default {
  limit: 25,
  total: 0,
  page: 0,
  allPage: 1,

  /**
   * 汽水音乐歌曲搜索
   * @param {String} keyword 关键词
   * @param {Number} page 页码（从 1 开始）
   * @param {Number} [limit] 每页数量（汽水固定返回 20）
   * @param {Number} [searchType] 0=歌曲，其它暂不支持
   */
  async search(keyword, page = 1, limit, searchType = 0) {
    assertQishuiEnabled('qs')
    if (limit == null) limit = this.limit
    const kw = (keyword || '').trim()

    if (!kw) {
      return { list: [], allPage: 0, limit, total: 0, source: 'qs' }
    }
    // 汽水搜索仅支持歌曲（searchType=0），歌手/专辑/歌单返回空
    if (searchType && searchType !== 0) {
      return { list: [], allPage: 0, limit, total: 0, source: 'qs' }
    }

    try {
      const cursor = (Math.max(1, page) - 1) * WEB_PAGE_SIZE
      const data = await qsAndroidSearch(kw, cursor, WEB_PAGE_SIZE)

      const list = parseSearchResponse(data)

      // 不足一页即到底；否则允许加载下一页
      const hasMore = list.length >= WEB_PAGE_SIZE
      const allPage = hasMore ? page + 1 : page
      const total = (page - 1) * WEB_PAGE_SIZE + list.length
      console.log('[QS Search] result', {
        keyword: kw,
        page,
        listLength: list.length,
        total,
        allPage,
        hasMore,
      })

      this.total = total
      this.page = page
      this.allPage = allPage

      return {
        list,
        allPage,
        limit,
        total,
        source: 'qs',
      }
    } catch (err) {
      console.error('[QS Search] failed', {
        keyword: kw,
        page,
        limit,
        message: err?.message || String(err),
        stack: err?.stack,
        hint: 'api.qishui.com/luna/search/track Android endpoint failed; check request parameters, network, or service response',
      })
      // 出错时返回空结果，避免整个搜索列表崩溃
      return { list: [], allPage: 0, limit, total: 0, source: 'qs' }
    }
  },
}
