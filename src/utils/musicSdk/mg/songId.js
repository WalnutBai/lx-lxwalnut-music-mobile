import { getMusicInfo } from './musicInfo'

const getSongId = async (mInfo) => {
  if (mInfo.songmid != mInfo.copyrightId) return mInfo.songmid
  const musicInfo = await getMusicInfo(mInfo.songmid)
  return musicInfo.songmid
}

//     console.log(body)

export default getSongId
