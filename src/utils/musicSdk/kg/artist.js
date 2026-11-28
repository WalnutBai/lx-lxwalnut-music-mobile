import { httpFetch } from '../../request'
import { getMusicInfosByList } from './musicInfo'
import { getBatchMusicQualityInfo } from './quality_detail'
const artistApi = {
  async getDetail(singerid) {
    if (!singerid || singerid == 0) throw new Error('歌手不存在')

    const requestObj = httpFetch(`http://mobiles.kugou.com/api/v5/singer/info?singerid=${singerid}`)
    let { body, statusCode } = await requestObj.promise
    if (statusCode !== 200) throw new Error('获取歌手信息失败')

    console.log('[KUGOU][detail] response_data:', JSON.stringify(body.data).substring(0, 500))

    return {
      artist: {
        id: singerid,
        name: body.data.singername,
        picUrl: body.data.imgurl ? body.data.imgurl.replace('{size}', '480') : '',
        briefDesc: body.data.intro || '',
        albumSize: body.data.albumcount || body.data.album_count || 0,
        songNum: body.data.songcount || body.data.song_count || 0,
        source: 'kg',
      },
    }
  },

  async getSongs(singerid, sort = 'hot', limit = 30, offset = 0) {
    if (!singerid || singerid == 0) throw new Error('歌手不存在')

    const page = Math.floor(offset / limit) + 1
    const requestObj = httpFetch(
      `http://mobiles.kugou.com/api/v5/singer/song?singerid=${singerid}&page=${page}&pagesize=${limit}`
    )
    let { body, statusCode } = await requestObj.promise
    if (statusCode !== 200) throw new Error('获取歌手歌曲列表失败')
    let listData = await getMusicInfosByList(body.data.info || [])
    let qualityInfoMap = {}
    try {
      qualityInfoMap = await getBatchMusicQualityInfo(
        listData.map((item) => item.hash).filter(Boolean)
      ).promise
    } catch (error) {
      console.warn(
        '[KuGou] 歌手歌曲音质详情获取失败，保留基础歌曲信息:',
        error instanceof Error ? error.message : error
      )
    }
    listData = listData.map((item) => {
      const qualityInfo = qualityInfoMap[item.hash]
      if (!qualityInfo || !Object.keys(qualityInfo._types).length) return item
      return {
        ...item,
        types: qualityInfo.types,
        _types: qualityInfo._types,
        meta: {
          ...item.meta,
          qualitys: qualityInfo.types,
          _qualitys: qualityInfo._types,
        },
      }
    })
    const total = body.data.total || 0
    const hasMore = offset + limit < total

    return {
      list: listData,
      hasMore,
      total,
    }
  },

  async getAlbums(singerid, limit = 30, offset = 0) {
    if (!singerid || singerid == 0) throw new Error('歌手不存在')

    const page = Math.floor(offset / limit) + 1
    const requestObj = httpFetch(
      `http://mobiles.kugou.com/api/v5/singer/album?singerid=${singerid}&page=${page}&pagesize=${limit}`
    )
    let { body, statusCode } = await requestObj.promise
    if (statusCode !== 200) throw new Error('获取歌手专辑列表失败')

    const albums = (body.data.info || []).map((album) => ({
      id: album.albumid,
      name: album.albumname || '',
      picUrl: album.imgurl ? album.imgurl.replace('{size}', '480') : '',
      img: album.imgurl ? album.imgurl.replace('{size}', '480') : '',
      publishTime: album.publishtime || '',
      size: album.songcount || album.count || 0,
      source: 'kg',
    }))

    const total = body.data.total || 0
    const hasMore = offset + limit < total

    return {
      hotAlbums: albums,
      hasMore,
      total,
    }
  },

  async getSimilar() {
    return { artists: [] }
  },
}

export default artistApi
