import { Alert } from 'react-native'
import { Navigation } from 'react-native-navigation'
import musicRecognition, {
  startRecognitionListener,
  stopRecognitionListener,
  type RecognitionResult,
} from '@/utils/nativeModules/musicRecognition'
import { confirmDialog, toast } from '@/utils/tools'
import { localizeZhTw } from '@/lang/zhTw'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import commonAction from '@/store/common/action'
import { addListMusics } from '@/core/list'
import { getListMusicSync } from '@/utils/listManage'
import { playList } from '@/core/player/player'
import { LIST_IDS, COMPONENT_IDS } from '@/config/constant'
import settingState from '@/store/setting/state'
import wyMusicDetail from '@/utils/musicSdk/wy/musicDetail'

let isListening = false

export const syncKgCookieToNative = async () => {
  await musicRecognition
    .setRecognitionCookie('kg', settingState.setting['common.kg_cookie'] || '')
    .catch(() => {})
}

export const startMusicRecognition = async () => {
  if (!musicRecognition.isAvailable()) {
    Alert.alert(
      localizeZhTw('需要重新编译'),
      localizeZhTw('听歌识曲功能需要重新编译原生代码才能使用，请在 Android Studio 中重新构建应用。'),
      [{ text: localizeZhTw('知道了') }]
    )
    return
  }

  try {
    await musicRecognition.checkOverlayPermission()
  } catch (e) {
    try {
      const confirmed = await confirmDialog({
        title: '需要悬浮窗权限',
        message: '听歌识曲功能需要悬浮窗权限才能在后台运行，是否前往设置开启？',
        confirmButtonText: '去设置',
      })

      if (confirmed) {
        await musicRecognition.openOverlayPermissionActivity()
        toast('请在设置中开启悬浮窗权限后返回')
      }
    } catch (dialogErr) {
      // user cancelled
    }
    return
  }

  await syncKgCookieToNative()

  musicRecognition.showFloatingButton()

  if (!isListening) {
    isListening = true
    startRecognitionListener(handleRecognitionEvent)
  }
}

const handleRecognitionEvent = (event: RecognitionResult) => {
  console.log('[MusicRecognition] event:', event)
  if (event.action === 'toast' && event.message) {
    toast(event.message)
    return
  }
  if (event.action === 'play') {
    console.log('[MusicRecognition] play event details:', JSON.stringify(event))
    playRecognizedSong(event)
  }
}

const playRecognizedSong = async (info: RecognitionResult) => {
  try {
    const source = info.source === 'wy' ? 'wy' : 'kg'
    if (source === 'wy' && info.songId) {
      const detail = await wyMusicDetail.getList([info.songId])
      const musicInfo = detail.list?.[0]
      if (!musicInfo) throw new Error('无法获取网易云歌曲详情')
      await addRecognizedSong(musicInfo)
      return
    }

    const songId = info.hash || info.songId || `kg_${Date.now()}`
    const coverUrl = info.cover ? info.cover.replace(/\{size\}/g, '400') : null
    const musicInfo: LX.Music.MusicInfo_kg = {
      id: songId,
      name: info.songname || '未知歌曲',
      singer: info.singername || '未知歌手',
      source: 'kg',
      albumName: info.album || '',
      interval: info.duration ? formatDuration(Number(info.duration)) : null,
      _interval: info.duration ? Number(info.duration) : 0,
      img: coverUrl,
      lrc: null,
      otherSource: null,
      hash: info.hash || '',
      types: [],
      _types: {},
      typeUrl: {},
      meta: {
        songId,
        albumName: info.album || '',
        albumId: info.albumId || '',
        picUrl: coverUrl,
        qualitys: [],
        _qualitys: {},
        hash: info.hash || '',
      },
    }
    await addRecognizedSong(musicInfo)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.log('[MusicRecognition] play error:', message)
    toast('播放失败: ' + message)
  }
}

const addRecognizedSong = async (musicInfo: LX.Music.MusicInfo) => {
  await addListMusics(
    LIST_IDS.DEFAULT,
    [musicInfo],
    settingState.setting['list.addMusicLocationType']
  )

  const list = getListMusicSync(LIST_IDS.DEFAULT)
  const index = list.findIndex((music) => music.id === musicInfo.id)
  if (index < 0) throw new Error('添加播放列表失败')

  await playList(LIST_IDS.DEFAULT, index)
  const existingPlayDetail = commonState.componentIds.find(
    (c) => c.name === COMPONENT_IDS.playDetail
  )
  if (existingPlayDetail) {
    try {
      await Navigation.pop(existingPlayDetail.id)
      commonAction.removeComponentId(existingPlayDetail.id)
    } catch (error) {
      console.log(
        '[MusicRecognition] pop previous PlayDetail failed:',
        error instanceof Error ? error.message : error
      )
    }
  }

  const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
  if (componentId) navigations.pushPlayDetailScreen(componentId)
}

const formatDuration = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}
