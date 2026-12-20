import initPlayer from './player'
import initPlayStatus from './playStatus'
import initPlayerEvent from './playerEvent'
import initWatchList from './watchList'
import initPlayProgress from './playProgress'
import initPlayStats from './playStats'
import initPreloadNextMusic from './preloadNextMusic'
import initLyric from './lyric'
import { attachPlaybackService } from '@/plugins/player/service'

export default async (setting: LX.AppSetting) => {
  await initPlayer(setting)
  await initLyric(setting)
  initPlayStatus()
  initPlayerEvent()
  initWatchList()
  initPlayProgress()
  initPlayStats()
  initPreloadNextMusic()
  await attachPlaybackService()
}
