import { Linking } from 'react-native'
import { errorDialog } from './utils'
import { handleMusicAction } from './musicAction'
import { handlePlayerAction, type PlayerAction } from './playerAction'
import { handleSonglistAction } from './songlistAction'
import { handleSearchAction } from './searchAction'
import { startMusicRecognition } from '@/core/musicRecognition'
import { setNavActiveId } from '@/core/common'
import { setPendingAction } from '@/core/pendingAction'
import settingState from '@/store/setting/state'
import { extname, stat } from '@/utils/fs'
import { handleFileMusicAction, handleFileJSAction, handleFileLXMCAction } from './fileAction'

const handleLinkAction = async (link: string) => {
  // console.log(link)
  const [url, hash] = link.split('#')
  const [type, action, ...paths] = url.replace('lxmusic://', '').split('/')
  const params: {
    paths: string[]
    data?: string
    [key: string]: any
  } = {
    paths: [],
  }
  if (hash) {
    const kwIdx = hash.indexOf('keyword=')
    if (kwIdx !== -1) {
      const kwEnd = hash.indexOf('&platform=', kwIdx)
      const kwEnd2 = hash.indexOf('&type=', kwIdx)
      const kwEnds = [kwEnd, kwEnd2].filter(e => e !== -1).sort((a, b) => a - b)
      if (kwEnds.length > 0) {
        params.keyword = decodeURIComponent(hash.substring(kwIdx + 8, kwEnds[0]))
      } else {
        params.keyword = decodeURIComponent(hash.substring(kwIdx + 8))
      }
    }
    const paramRegex = /([^&=]+)=([^&]*)/g
    let match
    while ((match = paramRegex.exec(hash)) !== null) {
      if (match[1] !== 'keyword') {
        params[match[1]] = decodeURIComponent(match[2] || '')
      }
    }
  }
  if (params.data) params.data = JSON.parse(decodeURIComponent(params.data))
  params.paths = paths.map((p) => decodeURIComponent(p))
  console.log(params)
  switch (type) {
    case 'music':
      await handleMusicAction(action, params)
      break
    case 'songlist':
      await handleSonglistAction(action, params)
      break
    case 'player':
      await handlePlayerAction(action as PlayerAction)
      break
    case 'search':
      await handleSearchAction(action, params)
      break
    case 'recognition':
      await startMusicRecognition()
      break
    case 'setting':
      setNavActiveId('nav_setting')
      break
    case 'nav':
      if (action === 'search' || params.target === 'search') {
        setPendingAction({ type: 'searchFocus' })
        setNavActiveId('nav_search')
        setTimeout(() => global.app_event.searchDeepLink(params.keyword || '', '', params.type || ''), 100)
      } else if (action === 'songlist' || params.target === 'songlist') {
        setPendingAction({ type: 'songlistImport' })
        // 2026-09-14 修复：这里原为 'nav_songList'（大写 L），不是合法 nav id，
        // 导致「网页/外部链接 → 通过链接导入歌单」时导航静默失败、导入弹窗永不弹出（无日志、无报错、无交互）。
        // 合法 id 是 'nav_songlist'（小写 l，见 @/config/constant 的 NAV_ID_Type）。
        const uiLayout = settingState.setting['list.uiLayout']
        if (uiLayout === 'v2' || uiLayout === 'v3') {
          // 新版布局下「歌单」不占主页页面（Home/Vertical/Main 的 visibleNavs 会过滤掉 nav_songlist），
          // 只作为「我的列表」的内联子视图存在；直接切 nav_songlist 会没有页面可显示，
          // 于是 SongList 不挂载、导入弹窗永远不弹。这里改为进「我的列表」再切到它的歌单子视图。
          setNavActiveId('nav_love')
          setTimeout(() => global.app_event.openMylistNavTarget('nav_songlist'), 100)
        } else {
          setNavActiveId('nav_songlist')
        }
        setTimeout(() => global.app_event.openSonglistImport(), 300)
      } else if (action === 'setting' || params.target === 'setting') {
        setNavActiveId('nav_setting')
      }
      break
    // default: throw new Error('Unknown type: ' + type)
  }
}

const handleFileAction = async (link: string) => {
  const file = await stat(link)
  // console.log(file)
  switch (extname(file.name)) {
    case 'json':
    case 'lxmc':
      await handleFileLXMCAction(file)
      break
    case 'js':
      await handleFileJSAction(file)
      break
    case 'ogg':
    case 'flac':
    case 'wav':
    case 'mp3':
      await handleFileMusicAction(file)
      break
    default:
      if (!file.mimeType?.startsWith('audio/')) throw new Error('Unknown file type')
      await handleFileMusicAction(file)
      break
  }
}

// const handleHttpAction = async(link: string) => {
// }

const runLinkAction = async (link: string) => {
  if (link.startsWith('lxmusic://')) {
    try {
      await handleLinkAction(link)
    } catch (err: any) {
      errorDialog(err.message)
      // focusWindow()
    }
  } else if (link.startsWith('file://') || link.startsWith('content://')) {
    try {
      await handleFileAction(link)
    } catch (err: any) {
      errorDialog(err.message)
      // focusWindow()
    }
  }
  //  else if (/^https?:\/\//.test(link)) {
  //   try {
  //     await handleHttpAction(link)
  //   } catch (err: any) {
  //     errorDialog(err.message)
  //     // focusWindow()
  //   }
  // }
}

export const initDeeplink = async () => {
  Linking.addEventListener('url', ({ url }) => {
    void runLinkAction(url)
    console.log('deeplink', url)
  })
  const initialUrl = await Linking.getInitialURL()
  if (initialUrl == null) return
  console.log('deeplink', initialUrl)
  void runLinkAction(initialUrl)
}
