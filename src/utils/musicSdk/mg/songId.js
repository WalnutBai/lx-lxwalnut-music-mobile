import { getMusicInfo } from './musicInfo'

const getSongId = async (mInfo) => {
  if (mInfo.songmid != mInfo.copyrightId) return mInfo.songmid
  const musicInfo = await getMusicInfo(mInfo.songmid)
  return musicInfo.songmid
}

//       'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
//       channel: '0146921',
//     },
//   })

//     console.log(body)

export default getSongId
