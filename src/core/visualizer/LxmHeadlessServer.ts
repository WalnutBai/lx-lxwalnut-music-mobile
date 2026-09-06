import { NativeModules } from 'react-native'
import { getMusicUrl, getLyricInfo } from '@/core/music/online'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { getListMusicSync } from '@/utils/listManage'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { getPlayQuality, getPreferredQuality } from '@/core/music/utils'
import { setStatusText } from '@/core/player/playStatus'
import { btoa } from 'react-native-quick-base64'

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
      return this.proxyPort
    } catch {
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
    } catch {}
  }

  send(type: string, data: Record<string, any> = {}) {
    if (type === 'loadAndPlay' && data.url) {
      if (data.url.includes('bilivideo.com') && !data.url.includes('mcdn.bilivideo')) {
        data.url = this.proxyUrl(data.url)
      }
      // WebDAV 直链：通过本地代理注入 Basic Auth 认证头
      const webdavUrl = settingState.setting['sync.webdav.url']
      if (webdavUrl) {
        const baseUrl = webdavUrl.endsWith('/') ? webdavUrl.slice(0, -1) : webdavUrl
        if (data.url.startsWith(baseUrl + '/') || data.url === baseUrl) {
          const username = settingState.setting['sync.webdav.username']
          const password = settingState.setting['sync.webdav.password']
          if (username && password) {
            const auth = 'Basic ' + btoa(`${username}:${password}`)
            data.url = this.proxyUrl(data.url, auth)
          }
        }
      }
    }
    const msg = JSON.stringify({ type, ...data })
    if (!this.isReady) {
      this.pendingMessages.push(msg)
      return
    }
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
        console.log(`[Web播放器] WebDAV歌曲: ${pMusicInfo.name}`)
        const { getWebDAVDownloadUrl } = await import('@/core/webdavMusic/drive')
        const url = await getWebDAVDownloadUrl(pMusicInfo)
        if (url && url.startsWith('http')) {
          console.log(`[Web播放器] WebDAV直链: ${url}`)
          setStatusText('')
          return url
        }
        console.log(`[Web播放器] WebDAV URL无效: ${url}`)
        setStatusText('Web播放器: WebDAV URL获取失败')
      } catch (err: any) {
        console.log(`[Web播放器] WebDAV获取URL失败: ${err?.message}`)
        setStatusText(`Web播放器: ${err?.message || '获取失败'}`)
      }
      return ''
    }

    if (!pMusicInfo.meta?._qualitys) return ''

    const preferredQuality = getPreferredQuality(pMusicInfo.source)
    const quality = getPlayQuality(preferredQuality, pMusicInfo, true)
    try {
      setStatusText('Web播放器: 获取URL...')
      console.log(`[Web播放器] ========== 开始获取URL ==========`)
      console.log(`[Web播放器] 歌曲: ${pMusicInfo.name}`)
      console.log(`[Web播放器] 请求音质: ${quality}`)

      const url = await getMusicUrl({
        musicInfo: pMusicInfo,
        quality,
        isRefresh: false,
        allowToggleSource: true,
      })

      console.log(`[Web播放器] 获取到URL: ${url || '空'}`)

      if (!url || url.length <= 10) {
        console.log(`[Web播放器] ❌ URL为空或过短`)
        setStatusText('Web播放器: 获取URL失败')
        return ''
      }

      console.log(`[Web播放器] ========== 开始验证URL ==========`)
      const { valid, actualQuality, actualSize, format, httpStatus, error } =
        await validateAudioUrl(
          url,
          quality,
          pMusicInfo.meta._qualitys,
          (msg) => console.log(`[Web播放器] ${msg}`),
          { source: pMusicInfo.source }
        )
      console.log(
        `[Web播放器] 验证结果: valid=${valid}, actualQuality=${actualQuality}, actualSize=${actualSize}, format=${format}, httpStatus=${httpStatus}, error=${error}`
      )

      if (valid) {
        console.log(`[Web播放器] ✅ URL验证通过`)
        setStatusText('')
        return url
      }

      // URL 验证失败，尝试换源
      console.log(`[Web播放器] ❌ URL验证失败，尝试换源...`)
      return await this.tryAlternativeSources(pMusicInfo, quality)
    } catch (err: any) {
      console.log(`[Web播放器] ❌ 异常: ${err?.message}`)
      setStatusText(`Web播放器: ${err?.message || '获取失败'}`)
    }

    return ''
  }

  private async tryAlternativeSources(pMusicInfo: any, quality: string): Promise<string> {
    try {
      const { getOtherSource } = await import('@/core/music/utils')
      const otherSources = await getOtherSource(pMusicInfo)
      console.log(`[Web播放器] 可用其他平台: ${otherSources.map((s: any) => s.source).join(', ')}`)

      for (const source of otherSources) {
        try {
          setStatusText(`Web播放器: 尝试 ${source.source}...`)
          console.log(`[Web播放器] >>> 尝试平台: ${source.source} | 歌曲: ${source.name}`)

          const url = await getMusicUrl({
            musicInfo: source,
            quality,
            isRefresh: false,
            allowToggleSource: false,
            silent: true,
          })

          if (!url || url.length <= 10) {
            console.log(`[Web播放器] ${source.source}: URL为空`)
            continue
          }

          const { valid } = await validateAudioUrl(
            url,
            quality,
            source.meta?._qualitys,
            (msg) => console.log(`[Web播放器] ${msg}`),
            { source: source.source }
          )

          if (valid) {
            console.log(`[Web播放器] ✅ 换源成功: ${source.source}`)
            setStatusText('')
            return url
          }
          console.log(`[Web播放器] ${source.source}: URL验证失败`)
        } catch (e: any) {
          console.log(`[Web播放器] ${source.source}: 失败 - ${e?.message}`)
        }
      }

      console.log(`[Web播放器] 所有平台均失败，播放下一首`)
      setStatusText('Web播放器: 换源失败，跳到下一首')
      try {
        const { playNext } = await import('@/core/player/player')
        void playNext(true)
      } catch {}
      return ''
    } catch (e: any) {
      console.log(`[Web播放器] 换源异常: ${e?.message}`)
      setStatusText('Web播放器: 换源异常，跳到下一首')
      try {
        const { playNext } = await import('@/core/player/player')
        void playNext(true)
      } catch {}
    }

    return ''
  }

  async getPlaylist() {
    try {
      const listId = playerState.playMusicInfo?.listId
      if (!listId) return []
      const list = getListMusicSync(listId)
      if (!list?.length) return []
      return list.map((t: any, i: number) => ({
        id: String(t.id || ''),
        title: t.name || t.title || '',
        artist: t.singer || t.artist || '',
        index: i,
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
