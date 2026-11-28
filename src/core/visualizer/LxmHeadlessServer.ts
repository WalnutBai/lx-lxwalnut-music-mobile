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
      webPlayerLog('proxy', 'local_proxy_started', { port: this.proxyPort })
      return this.proxyPort
    } catch (e: any) {
      webPlayerLog('proxy', 'local_proxy_start_failed', { error: e?.message })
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
      webPlayerLog('rn_to_web', 'inject_script_failed', { error: e?.message })
    }
  }

  send(type: string, data: Record<string, any> = {}) {
    if (type === 'loadAndPlay' && data.url) {
      const isLocal = data.url.includes('127.0.0.1') || data.url.startsWith('file://')
      if (!isLocal) {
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
    const logData: Record<string, any> = { ...data }
    if (typeof logData.url === 'string' && logData.url.includes('auth=')) {
      logData.url = logData.url.replace(/auth=[^&]+/, 'auth=***')
    }
    if (type === 'loadAndPlay') delete logData.lrc
    if (type === 'loadPlaylist') logData.list = `[${logData.list?.length ?? 0} songs]`
    if (!this.isReady) {
      this.pendingMessages.push(msg)
      return
    }
    webPlayerLog('rn_to_web', type, logData)
    this.sendRaw(msg)
  }

  async getSongUrl(): Promise<string> {
    const pMusicInfo = (playerState.playMusicInfo as any)?.musicInfo
    if (!pMusicInfo) return ''

    const isWebDAVMusic = 'webdav' in pMusicInfo.meta && (pMusicInfo.meta as any).webdav === true
    if (isWebDAVMusic) {
      try {
        await this.initProxy()
        setStatusText('Web播放器: 获取WebDAV URL...')
        webPlayerLog('get_url', 'webdav_song', { name: pMusicInfo.name })
        const { getWebDAVDownloadUrl } = await import('@/core/webdavMusic/drive')
        const url = await getWebDAVDownloadUrl(pMusicInfo)
        if (url && url.startsWith('http')) {
          webPlayerLog('get_url', 'webdav_direct_url', { url })
          setStatusText('')
          return url
        }
        webPlayerLog('get_url', 'webdav_url_invalid', { url })
        setStatusText('Web播放器: WebDAV URL获取失败')
      } catch (err: any) {
        webPlayerLog('get_url', 'webdav_get_url_failed', { error: err?.message })
        setStatusText(`Web播放器: ${err?.message || '获取失败'}`)
      }
      return ''
    }

    if (!pMusicInfo.meta?._qualitys) return ''

    const preferredQuality = getPreferredQuality(pMusicInfo.source)
    const quality = getPlayQuality(preferredQuality, pMusicInfo, true)
    try {
      setStatusText('Web播放器: 获取URL...')
      webPlayerLog('get_url', 'fetch_online_url_start', {
        name: pMusicInfo.name,
        source: pMusicInfo.source,
        quality,
      })

      const url = await getMusicUrl({
        musicInfo: pMusicInfo,
        quality,
        isRefresh: false,
        allowToggleSource: true,
      })

      webPlayerLog('get_url', 'url_fetched', { url: url || 'empty', len: (url || '').length })

      if (!url || url.length <= 10) {
        webPlayerLog('get_url', 'url_empty_or_too_short', {})
        setStatusText('Web播放器: 获取URL失败')
        return ''
      }

      setStatusText('')
      return url
    } catch (err: any) {
      webPlayerLog('get_url', 'fetch_error', { error: err?.message })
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
