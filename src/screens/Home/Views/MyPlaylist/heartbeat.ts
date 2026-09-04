import wyDailyRecApi from '@/utils/musicSdk/wy/dailyRec'
import wyMusicDetailApi from '@/utils/musicSdk/wy/musicDetail'
import { playOnlineList } from '@/core/list'
import { MUSIC_TOGGLE_MODE } from '@/config/constant'
import { updateSetting } from '@/core/common'
import userState from '@/store/user/state'
import wyApi from '@/utils/musicSdk/wy/user'
import { toast } from '@/utils/tools'

export const startWyHeartbeat = async (
  playlistId: string | number,
  uid: string,
  cookie: string
) => {
  try {
    toast('正在开启心动模式...')
    let ids = Array.from(userState.wy_liked_song_ids)
    if (!ids.length) ids = (await wyApi.getLikedSongList(uid, cookie)).map(String)
    if (!ids.length) {
      toast('没有喜欢的歌曲')
      return
    }

    const randomSongId = ids[Math.floor(Math.random() * ids.length)]
    const musicInfoRes = await wyMusicDetailApi.getList([randomSongId], 0, true)
    const firstSong = musicInfoRes.list[0]
    if (!firstSong) {
      toast('获取歌曲详情失败')
      return
    }
    const result = await wyDailyRecApi.getHeartbeatModeList(cookie, playlistId, randomSongId)
    updateSetting({ 'player.togglePlayMethod': MUSIC_TOGGLE_MODE.heartbeat })
    playOnlineList('heartbeat', [firstSong, ...result.list].filter(Boolean), 0, false)
    toast('心动模式已开启')
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    toast(`开启心动模式失败: ${message}`)
  }
}
