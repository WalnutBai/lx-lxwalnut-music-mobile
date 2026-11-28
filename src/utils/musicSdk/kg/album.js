import { getMusicInfosByList } from './musicInfo'
import { getBatchMusicQualityInfo } from './quality_detail'
import { createHttpFetch } from './util'
const albumApi = {
  supportsPaging: true,
  async getAlbumInfo(id) {
    const albumInfoRequest = await createHttpFetch(
      'http://kmrserviceretry.kugou.com/container/v1/album?dfid=1tT5He3kxrNC4D29ad1MMb6F&mid=22945702112173152889429073101964063697&userid=0&appid=1005&clientver=11589',
      {
        method: 'POST',
        body: {
          appid: 1005,
          clienttime: 1681833686,
          clientver: 11589,
          data: [{ album_id: id }],
          fields:
            'language,grade_count,intro,mix_intro,heat,category,sizable_cover,cover,album_name,type,quality,publish_company,grade,special_tag,author_name,publish_date,language_id,album_id,exclusive,is_publish,trans_param,authors,album_tag',
          isBuy: 0,
          key: 'e6f3306ff7e2afb494e89fbbda0becbf',
          mid: '22945702112173152889429073101964063697',
          show_album_tag: 0,
        },
      }
    )
    if (!albumInfoRequest) return Promise.reject(new Error('get album info failed.'))
    const albumInfo = albumInfoRequest[0]

    return {
      name: albumInfo.album_name,
      image: albumInfo.sizable_cover.replace('{size}', 240),
      desc: albumInfo.intro,
      authorName: albumInfo.author_name,
      // play_count: this.formatPlayCount(info.count),
    }
  },
  async getAlbumDetail(id, page = 1, limit = 200, withInfo = true) {
    const albumList = await createHttpFetch(
      `http://mobiles.kugou.com/api/v3/album/song?version=9108&albumid=${id}&plat=0&pagesize=${limit}&area_code=0&page=${page}&with_res_tag=0`,
      {}
    )
    let result = await getMusicInfosByList(albumList.info)
    let qualityInfoMap = {}
    try {
      qualityInfoMap = await getBatchMusicQualityInfo(
        result.map((item) => item.hash).filter(Boolean)
      ).promise
    } catch (error) {
      console.warn(
        '[KuGou] 专辑歌曲音质详情获取失败，保留基础歌曲信息:',
        error instanceof Error ? error.message : error
      )
    }
    result = result.map((item) => {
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

    const info = withInfo ? await this.getAlbumInfo(id) : {}

    return {
      list: result || [],
      page,
      limit,
      total: albumList.total,
      source: 'kg',
      info: {
        name: info.name,
        img: info.image,
        desc: info.desc,
        author: info.authorName,
        // play_count: this.formatPlayCount(info.count),
      },
    }
  },
  async getAlbum(id) {
    const limit = 200
    const all = []
    let total = 0
    let firstInfo = null
    let page = 1
    while (page <= 50) {
      const data = await this.getAlbumDetail(id, page, limit, page === 1)
      if (!firstInfo) firstInfo = data.info
      total = Number(data.total) || total
      const list = data.list || []
      if (!list.length) break
      all.push(...list)
      if (total > 0 ? all.length >= total : list.length < limit) break
      page++
    }
    return {
      list: all,
      info: {
        id: id,
        name: firstInfo?.name || '',
        img: firstInfo?.img || '',
        desc: firstInfo?.desc || '',
        author: firstInfo?.author || '',
        source: 'kg',
        size: total || all.length,
      },
    }
  },
}

export default albumApi
