import { httpFetch } from '../../request'
import { filterMusicInfoList } from './musicInfo'

const boardList = [
  {
    id: 'mg__27553319',
    name: '新歌榜',
    bangid: '27553319',
    source: 'mg',
  },
  {
    id: 'mg__27186466',
    name: '热歌榜',
    bangid: '27186466',
    source: 'mg',
  },
  {
    id: 'mg__27553408',
    name: '原创榜',
    bangid: '27553408',
    source: 'mg',
  },
  {
    id: 'mg__75959118',
    name: '音乐风向榜',
    bangid: '75959118',
    source: 'mg',
  },
  {
    id: 'mg__76557036',
    name: '彩铃分贝榜',
    bangid: '76557036',
    source: 'mg',
  },
  {
    id: 'mg__76557745',
    name: '会员臻爱榜',
    bangid: '76557745',
    source: 'mg',
  },
  {
    id: 'mg__23189800',
    name: '港台榜',
    bangid: '23189800',
    source: 'mg',
  },
  {
    id: 'mg__23189399',
    name: '内地榜',
    bangid: '23189399',
    source: 'mg',
  },
  {
    id: 'mg__19190036',
    name: '欧美榜',
    bangid: '19190036',
    source: 'mg',
  },
  {
    id: 'mg__83176390',
    name: '国风金曲榜',
    bangid: '83176390',
    source: 'mg',
  },
]
export default {
  limit: 200,
  list: [
    {
      id: 'mgyyb',
      name: '音乐榜',
      bangid: '27553319',
    },
    {
      id: 'mgysb',
      name: '影视榜',
      bangid: '23603721',
    },
    {
      id: 'mghybnd',
      name: '华语内地榜',
      bangid: '23603926',
    },
    {
      id: 'mghyjqbgt',
      name: '华语港台榜',
      bangid: '23603954',
    },
    {
      id: 'mgomb',
      name: '欧美榜',
      bangid: '23603974',
    },
    {
      id: 'mgrhb',
      name: '日韩榜',
      bangid: '23603982',
    },
    {
      id: 'mgwlb',
      name: '网络榜',
      bangid: '23604058',
    },
    {
      id: 'mgclb',
      name: '彩铃榜',
      bangid: '23604023',
    },
    {
      id: 'mgktvb',
      name: 'KTV榜',
      bangid: '23604040',
    },
    {
      id: 'mgrcb',
      name: '原创榜',
      bangid: '23604032',
    },
  ],
  getUrl(id, page) {
    return `https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/querycontentbyId.do?columnId=${id}&needAll=0`
  },
  successCode: '000000',
  requestBoardsObj: null,
  getBoardsData() {
    if (this.requestBoardsObj) this._requestBoardsObj.cancelHttp()
    this.requestBoardsObj = httpFetch('https://app.c.nf.migu.cn/pc/bmw/rank/rank-index/v1.0', {
      // this.requestBoardsObj = httpFetch('https://app.c.nf.migu.cn/MIGUM3.0/v1.0/template/rank-list/release', {
      // this.requestBoardsObj = httpFetch('https://app.c.nf.migu.cn/MIGUM2.0/v2.0/content/indexrank.do?templateVersion=8', {
      headers: {
        Referer: 'https://app.c.nf.migu.cn/',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 5.1.1; Nexus 6 Build/LYZ28E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/59.0.3071.115 Mobile Safari/537.36',
        channel: '0146921',
      },
    })
    return this.requestBoardsObj.promise
  },
  getData(url) {
    const requestObj = httpFetch(url)
    return requestObj.promise
  },
  // filterBoardsData(listData, list = [], ids = new Set()) {
  //       ids.add(item.rankId)
  //       list.push({
  //         id: 'mg__' + item.rankId,
  //         name: item.rankName,
  //         bangid: String(item.rankId),
  //         source: 'mg',
  //       })
  //     } else if (item.contents) this.filterBoardsData(item.contents, list, ids)
  //   }
  //   // console.log(rawList)

  //         id: 'mg__' + data.rankId,
  //         name: data.rankName,
  //         bangid: String(data.rankId),
  //       })
  //     }
  //   }
  async getBoards(retryNum = 0) {
    //   response = await this.getBoardsData()
    // } catch (error) {
    // // console.log(response.body.data.contentItemList)
    // console.log(list)
    // // console.log(JSON.stringify(list))
    // this.list = list
    //   list,
    //   source: 'mg',
    // }
    this.list = boardList
    return {
      list: boardList,
      source: 'mg',
    }
  },
  getList(bangid, page, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    return this.getData(this.getUrl(bangid, page)).then(({ statusCode, body }) => {
      // console.log(body)
      if (statusCode !== 200 || body.code !== this.successCode)
        return this.getList(bangid, page, retryNum)
      const list = filterMusicInfoList(body.columnInfo.contents.map((m) => m.objectInfo))
      return {
        total: list.length,
        list,
        limit: this.limit,
        page,
        source: 'mg',
      }
    })
  },

  getDetailPageUrl(id) {
    if (typeof id == 'string') id = id.replace('mg__', '')
    for (const item of boardList) {
      if (item.bangid == id) {
        return `https://music.migu.cn/v3/music/top/${item.webId}`
      }
    }
    return null
  },
}
