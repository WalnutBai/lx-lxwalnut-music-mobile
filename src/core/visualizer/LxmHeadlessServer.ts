import { NativeModules } from 'react-native'
import { getMusicUrl, getLyricInfo } from '@/core/music/online'
import { getListMusicSync } from '@/utils/listManage'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { getPlayQuality, getPreferredQuality } from '@/core/music/utils'
import { setStatusText } from '@/core/player/playStatus'
import { btoa } from 'react-native-quick-base64'
import { webPlayerLog } from '@/utils/webPlayerLog'

const { LocalProxy } = NativeModules

const SOURCE_REFERERS: Record<string, string> = {
  wy: 'https://music.163.com/',
  tx: 'https://y.qq.com/',
  kg: 'https://www.kuwo.cn/',
  mg: 'https://music.migu.cn/',
  bilibili: 'https://www.bilibili.com/',
}

class LxmHeadlessServer {
  private webViewRef: React.RefObject<any> = null
  private isReady = false
  private pendingMessages: string[] = []
  private proxyPort = -1

  setWebViewRef(ref: React.RefObject<any>) {
    this.webViewRef = ref
  }

  async initProxy() {
    if (this.proxyPort > 0) return this.proxyPort
    try {
      this.proxyPort = await LocalProxy.start()
      webPlayerLog('代理', '本地代理已启动', { port: this.proxyPort })
      return this.proxyPort
    } catch (e: any) {
      webPlayerLog('代理', '本地代理启动失败', { error: e?.message })
      return -1
    }
  }

  proxyUrl(url: string, auth?: string): string {
    if (this.proxyPort <= 0 || !url.startsWith('http')) return url
    const mi = (playerState.playMusicInfo as any)?.musicInfo
    const source = mi?.source || ''
    let referer = SOURCE_REFERERS[source] || ''
    if (source === 'bilibili') {
      const bvid = (mi?.meta as any)?._bilibiliData?.bvid || (mi?.meta as any)?.albumName || ''
      if (bvid) referer = `https://www.bilibili.com/video/${bvid}`
    }
    let result = `http://127.0.0.1:${this.proxyPort}/proxy?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}`
    if (auth) result += `&auth=${encodeURIComponent(auth)}`
    return result
  }

  stopProxy() {
    if (this.proxyPort > 0) {
      LocalProxy.stop()
      this.proxyPort = -1
    }
  }

  setReady(ready: boolean) {
    this.isReady = ready
    if (ready) {
      this.initProxy()
      if (this.pendingMessages.length > 0) {
        this.pendingMessages.forEach((m) => this.sendRaw(m))
        this.pendingMessages = []
      }
    }
  }

  private sendRaw(json: string) {
    try {
      const js = `window.__handleRNMessage && window.__handleRNMessage(${JSON.stringify(json)})`
      if (!this.webViewRef?.current) return
      this.webViewRef.current.injectJavaScript(js)
    } catch (e: any) {
      webPlayerLog('RN→Web', '注入脚本失败', { error: e?.message })
    }
  }

  send(type: string, data: Record<string, any> = {}) {
    if (type === 'loadAndPlay' && data.url) {
      // 所有在线音频统一经本地代理转发：代理回 Access-Control-Allow-Origin: *，
      // 解决「部分 WebView 因最终音频 CDN（如 kuwo）无 CORS 头，导致 <audio crossOrigin=anonymous>
      // 请求失败、地形不出声/不播放」的问题。bilibili/WebDAV 原本就走代理，此处统一为全量。
      // proxyUrl 在代理未就绪(proxyPort<=0)或URL非http时原样返回，等价于旧行为，不会更差。
      const isLocal = data.url.includes('127.0.0.1') || data.url.startsWith('file://')
      if (!isLocal) {
        // WebDAV 直链：通过本地代理注入 Basic Auth 认证头
        const webdavUrl = settingState.setting['sync.webdav.url']
        let auth: string | undefined
        if (webdavUrl) {
          const baseUrl = webdavUrl.endsWith('/') ? webdavUrl.slice(0, -1) : webdavUrl
          if (data.url.startsWith(baseUrl + '/') || data.url === baseUrl) {
            const username = settingState.setting['sync.webdav.username']
            const password = settingState.setting['sync.webdav.password']
            if (username && password) auth = 'Basic ' + btoa(`${username}:${password}`)
          }
        }
        data.url = this.proxyUrl(data.url, auth)
      }
    }
    const msg = JSON.stringify({ type, ...data })
    // 脱敏 + 精简：避免敏感信息/超大载荷污染日志（发布版）
    const logData: Record<string, any> = { ...data }
    if (typeof logData.url === 'string' && logData.url.includes('auth=')) {
      logData.url = logData.url.replace(/auth=[^&]+/, 'auth=***')
    }
    if (type === 'loadAndPlay') delete logData.lrc          // 歌词体量大，发布版不输出
    if (type === 'loadPlaylist') logData.list = `[${logData.list?.length ?? 0} 首]` // 100 项列表只记数量
    if (!this.isReady) {
      this.pendingMessages.push(msg)
      return
    }
    webPlayerLog('RN→Web', type, logData)
    this.sendRaw(msg)
  }

  async getSongUrl(): Promise<string> {
    const pMusicInfo = (playerState.playMusicInfo as any)?.musicInfo
    if (!pMusicInfo) return ''

    // WebDAV 歌曲：直接获取直链 URL，不依赖 _qualitys 和 online getMusicUrl
    const isWebDAVMusic = 'webdav' in pMusicInfo.meta && (pMusicInfo.meta as any).webdav === true
    if (isWebDAVMusic) {
      try {
        await this.initProxy()
        setStatusText('Web播放器: 获取WebDAV URL...')
        webPlayerLog('取URL', 'WebDAV歌曲', { name: pMusicInfo.name })
        const { getWebDAVDownloadUrl } = await import('@/core/webdavMusic/drive')
        const url = await getWebDAVDownloadUrl(pMusicInfo)
        if (url && url.startsWith('http')) {
          webPlayerLog('取URL', 'WebDAV直链', { url })
          setStatusText('')
          return url
        }
        webPlayerLog('取URL', 'WebDAV URL无效', { url })
        setStatusText('Web播放器: WebDAV URL获取失败')
      } catch (err: any) {
        webPlayerLog('取URL', 'WebDAV获取URL失败', { error: err?.message })
        setStatusText(`Web播放器: ${err?.message || '获取失败'}`)
      }
      return ''
    }

    if (!pMusicInfo.meta?._qualitys) return ''

    const preferredQuality = getPreferredQuality(pMusicInfo.source)
    const quality = getPlayQuality(preferredQuality, pMusicInfo, true)
    try {
      setStatusText('Web播放器: 获取URL...')
      webPlayerLog('取URL', '开始获取在线播放地址', { name: pMusicInfo.name, source: pMusicInfo.source, quality })

      const url = await getMusicUrl({
        musicInfo: pMusicInfo,
        quality,
        isRefresh: false,
        allowToggleSource: true,
      })

      webPlayerLog('取URL', '获取到URL', { url: url || '空', len: (url || '').length })

      if (!url || url.length <= 10) {
        webPlayerLog('取URL', 'URL为空或过短', {})
        setStatusText('Web播放器: 获取URL失败')
        return ''
      }

      setStatusText('')
      return url
    } catch (err: any) {
      webPlayerLog('取URL', '获取异常', { error: err?.message })
      setStatusText(`Web播放器: ${err?.message || '获取失败'}`)
    }

    return ''
  }

  async getPlaylist() {
    try {
      const listId = playerState.playMusicInfo?.listId
      if (!listId) return []
      const list = getListMusicSync(listId)
      if (!list?.length) return []
      return list.map((track, index) => ({
        id: String(track.id || ''),
        title: track.name || track.title || '',
        artist: track.singer || track.artist || '',
        index,
      }))
    } catch {
      return []
    }
  }

  async getLrc(): Promise<string> {
    const pMusicInfo = (playerState.playMusicInfo as any)?.musicInfo
    if (!pMusicInfo) return ''

    const cached = (playerState as any).musicInfo?.lrc
    if (cached && cached.length > 10) return cached

    try {
      const info = await getLyricInfo({
        musicInfo: pMusicInfo as any,
        isRefresh: false,
        allowToggleSource: false,
      })
      const lrcText = info?.lyric || ''
      if (lrcText && lrcText.length > 10) return lrcText
    } catch {}

    return ''
  }
}

export const lxmHeadlessServer = new LxmHeadlessServer()
