import { MUSIC_TOGGLE_MODE } from '@/config/constant'
import { updateSetting } from '@/core/common'
import AsyncStorage from '@react-native-async-storage/async-storage'
import playerState from '@/store/player/state'
import { lxmHeadlessServer } from '@/core/visualizer/LxmHeadlessServer'
import { recordExternalPlay } from '@/core/init/player/playStats'
import { pause } from '@/core/player/player'
import { webPlayerLog } from '@/utils/webPlayerLog'

export type PlayMode = 'listLoop' | 'singleLoop' | 'random' | 'list' | 'none'
type SyncCallback = (type: string, data: any) => void

export class WebViewSyncManager {
  private syncCallbacks: SyncCallback[] = []
  private isSwitchingTrack = false
  private lastSwitchTime = 0
  private expectedSongId = ''
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private playlist: Array<{ id: string; title: string; artist: string; index: number }> = []
  private currentIndex = -1
  private playMode: PlayMode = 'listLoop'
  private dispatchLock = false
  // Web 播放接管期间，是否已经把原生播放器停下来（避免重复调用与退出时误恢复）
  private nativePausedByWeb = false

  private static SWITCH_DEBOUNCE_MS = 800
  private static POLL_INTERVAL = 150
  private static POLL_TIMEOUT = 8000

  constructor(webViewRef: React.RefObject<any>) {
    lxmHeadlessServer.setWebViewRef(webViewRef)
    this.loadPlayMode()
  }

  addSyncCallback(cb: SyncCallback) { this.syncCallbacks.push(cb) }

  /**
   * 交给 Web 播放：无条件终止原生播放器，只保留「当前曲目 / 列表」等状态。
   * 由 index.tsx 在页面就绪时立即调用 —— 必须赶在取播放地址之前，
   * 否则取地址那几秒里原生仍在出声（表现为「有效果但有延迟」）。
   * 必须用 pause 而不是 stop —— stop 会让播放列表变成空（isEmpty），
   * 而 headless 同步链路（取地址、取歌词、切曲）依赖这些状态。
   */
  activate() {
    webPlayerLog('接管', 'Web播放器激活，准备接管原生播放')
    this.takeoverNativePlayback()
  }

  private takeoverNativePlayback() {
    if (this.nativePausedByWeb) return
    this.nativePausedByWeb = true
    webPlayerLog('接管', '已暂停原生播放器（避免重复出声）')
    pause().catch(() => { webPlayerLog('接管', '暂停原生播放器异常', {}) })
  }

  private releaseNativePlayback() {
    if (!this.nativePausedByWeb) return
    this.nativePausedByWeb = false
    // 只是把控制权还给原生（保持暂停），不自动续播 —— 续播由用户按下播放键决定
    webPlayerLog('接管', '释放原生播放器接管（控制权交还原生，保持暂停）')
  }

  deactivate() { this.isSwitchingTrack = false; this.expectedSongId = ''; if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null } }

  private canSwitchTrack() {
    if (this.isSwitchingTrack) return false
    if (Date.now() - this.lastSwitchTime < WebViewSyncManager.SWITCH_DEBOUNCE_MS) return false
    return true
  }

  private getCurrentUIId() { return (playerState.playMusicInfo as any)?.musicInfo?.id || '' }

  private markSwitchStart(id: string) { this.isSwitchingTrack = true; this.lastSwitchTime = Date.now(); this.expectedSongId = id }
  private markSwitchEnd() { this.isSwitchingTrack = false; this.expectedSongId = ''; if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null } }

  private async switchToTrack(newIndex: number) {
    const listId = playerState.playMusicInfo?.listId
    const item = this.playlist[newIndex]
    if (!listId || !item) return
    this.lastDispatchedId = ''
    this.markSwitchStart(item.id)
    webPlayerLog('切歌', '切换到列表项', { newIndex, id: item.id, title: item.title })
    try {
      const { playListHeadlessServer } = await import('@/core/player/player')
      await playListHeadlessServer(listId, newIndex)
      this.pollDataReady(item.id)
    } catch (e: any) {
      webPlayerLog('切歌', '切换失败', { error: e?.message })
      this.markSwitchEnd()
    }
  }

  private lastDispatchedId = ''

  private pollDataReady(expectedId: string) {
    if (this.lastDispatchedId === expectedId) return
    if (this.pollTimer) clearTimeout(this.pollTimer)
    const t0 = Date.now()
    const poll = () => {
      const uiId = this.getCurrentUIId()
      if (uiId === expectedId) {
        this.markSwitchEnd()
        this.lastDispatchedId = expectedId
        setTimeout(() => this.dispatch(), 100)
        return
      }
      if (Date.now() - t0 > WebViewSyncManager.POLL_TIMEOUT) {
        this.markSwitchEnd()
        this.lastDispatchedId = expectedId
        webPlayerLog('同步', '轮询超时，强制dispatch', {})
        this.dispatch()
        return
      }
      this.pollTimer = setTimeout(poll, WebViewSyncManager.POLL_INTERVAL)
    }
    this.pollTimer = setTimeout(poll, WebViewSyncManager.POLL_INTERVAL)
  }

  onTrackChanged() {
    if (this.isSwitchingTrack) return
    const id = this.getCurrentUIId()
    if (id) this.pollDataReady(id)
  }

  setReady(ready: boolean) {
    lxmHeadlessServer.setReady(ready)
    if (ready) this.syncCallbacks.forEach(cb => cb('ready', {}))
  }

  private getNextIndex(direction: 'next' | 'prev', isAutoToggle = false): number {
    if (this.playlist.length === 0) return -1
    if (direction === 'prev') return (this.currentIndex - 1 + this.playlist.length) % this.playlist.length
    switch (this.playMode) {
      case 'singleLoop':
        // 单曲循环：仅「自动连播」（当前曲自然播完）时重播当前曲；
        // 用户手动点「下一首」应切到下一首（listLoop 行为），否则永远无法跳出单曲循环
        if (isAutoToggle) return this.currentIndex
        return (this.currentIndex + 1) % this.playlist.length
      case 'random': {
        if (this.playlist.length <= 1) return 0
        let next: number
        do { next = Math.floor(Math.random() * this.playlist.length) } while (next === this.currentIndex)
        return next
      }
      case 'list': return this.currentIndex + 1 < this.playlist.length ? this.currentIndex + 1 : -1
      case 'listLoop':
      default: return (this.currentIndex + 1) % this.playlist.length
    }
  }

  handleWebViewMessage(event: any) {
    try {
      const data = JSON.parse(event.nativeEvent.data)
      // Web 端 console.log 桥接消息（type==='log'）直接记内层 message，避免重复 + 不标「未知」
      webPlayerLog('Web→RN', data.type, data.type === 'log' ? (data.message ?? data) : data)
      switch (data.type) {
        case 'ready': this.setReady(true); break
        case 'playbackState':
          webPlayerLog('播放状态', 'Web上报播放状态', { playing: data.playing, paused: data.paused, ended: data.ended })
          if (!this.isSwitchingTrack && data.ended) this.handleEnded()
          break
        case 'prev': { if (this.canSwitchTrack()) { const i = this.getNextIndex('prev'); webPlayerLog('切歌', 'Web请求上一首', { index: i }); if (i >= 0) this.switchToTrack(i) } break }
        case 'next': { if (this.canSwitchTrack()) { const i = this.getNextIndex('next'); webPlayerLog('切歌', 'Web请求下一首', { index: i }); if (i >= 0) this.switchToTrack(i) } break }
        case 'playFromList': if (data.index != null && this.canSwitchTrack()) { webPlayerLog('切歌', 'Web请求播放列表项', { index: data.index }); this.switchToTrack(data.index) } break
        case 'playMode': this.setPlayMode(data.mode || 'listLoop'); break
        case 'needTrackData': if (!this.isSwitchingTrack) { this.dispatch() } break
        case 'exitSync': this.deactivate(); webPlayerLog('同步', 'Web请求退出同步'); break
        case 'rendered': webPlayerLog('渲染状态', 'Web渲染上报', { ok: data.ok, reason: data.reason, w: data.w, h: data.h }); break
        case 'log': break
        default: webPlayerLog('Web→RN', `未知消息类型: ${data.type}`)
      }
      this.syncCallbacks.forEach(cb => cb(data.type, data))
    } catch (e: any) {
      webPlayerLog('Web→RN', '消息解析失败', { error: e?.message, raw: event?.nativeEvent?.data })
    }
  }

  private handleEnded() {
    if (!this.canSwitchTrack()) return
    const i = this.getNextIndex('next', true)
    webPlayerLog('播放状态', '当前曲目自然结束，自动切下一首', { nextIndex: i })
    if (i >= 0) this.switchToTrack(i)
  }

  private async dispatch() {
    if (this.dispatchLock) return
    this.dispatchLock = true
    try {
      const pMusicInfo = (playerState.playMusicInfo as any)?.musicInfo
      if (!pMusicInfo) { webPlayerLog('同步', '无当前曲目，终止dispatch'); return }
      const uiId = pMusicInfo.id || ''
      if (this.expectedSongId && uiId !== this.expectedSongId) { webPlayerLog('同步', '曲目ID不匹配，跳过', { expected: this.expectedSongId, actual: uiId }); return }

      // 兜底：页面就绪时若 activate() 未被调用（异常路径），这里再补一次
      this.takeoverNativePlayback()

      webPlayerLog('同步', '开始获取播放地址与歌词', { id: uiId, name: pMusicInfo.name, source: pMusicInfo.source, singer: pMusicInfo.singer })
      const [url, lrc] = await Promise.all([
        lxmHeadlessServer.getSongUrl(),
        lxmHeadlessServer.getLrc(),
      ])
      if (!url) {
        webPlayerLog('同步', '获取URL失败，尝试下一首', {})
        const { playNext } = await import('@/core/player/player')
        void playNext(true)
        return
      }

      const list = await lxmHeadlessServer.getPlaylist()
      this.playlist = list
      this.currentIndex = list.findIndex(i => i.title === (pMusicInfo.name || ''))
      if (this.currentIndex < 0) this.currentIndex = 0

      // 听歌统计：Web 播放只传 URL，启动即计 1 次，playTime 用歌曲时长估算
      void recordExternalPlay(pMusicInfo as LX.Music.MusicInfo, 'web', this.parseInterval(pMusicInfo.interval))

      lxmHeadlessServer.send('loadAndPlay', {
        id: uiId, title: pMusicInfo.name || '', singer: pMusicInfo.singer || '',
        url, pic: pMusicInfo.meta?.picUrl || '',
        duration: this.parseInterval(pMusicInfo.interval), album: pMusicInfo.meta?.albumName || '',
        lrc: lrc || '',
      })
      // Web 端 loadAndPlay 在「目标 URL 与当前 src 相同」时会整段跳过播放（防重载），
      // 表现为：原生已停、Web 却没出声。此时补一条 play 指令强制起播。
      lxmHeadlessServer.send('play', {})
      if (list.length > 0) {
        lxmHeadlessServer.send('loadPlaylist', { list, currentIndex: this.currentIndex })
      }
      lxmHeadlessServer.send('playMode', { mode: this.playMode })
    } finally {
      this.dispatchLock = false
    }
  }

  async setPlayMode(mode: PlayMode) {
    this.playMode = mode
    webPlayerLog('播放模式', '设置播放模式', { mode })
    try {
      await AsyncStorage.setItem('viz_play_mode', mode)
      const map: Record<string, string> = { singleLoop: MUSIC_TOGGLE_MODE.singleLoop, random: MUSIC_TOGGLE_MODE.random, list: MUSIC_TOGGLE_MODE.list }
      await updateSetting({ 'player.togglePlayMethod': map[mode] || MUSIC_TOGGLE_MODE.listLoop })
      lxmHeadlessServer.send('playMode', { mode })
    } catch {}
  }

  private async loadPlayMode() {
    try { const s = await AsyncStorage.getItem('viz_play_mode'); if (s && ['listLoop', 'singleLoop', 'random', 'list'].includes(s)) this.playMode = s as PlayMode } catch {}
  }

  private parseInterval(s: string | null | undefined): number {
    if (!s || typeof s !== 'string') return 0
    const p = s.split(':')
    return p.length === 2 ? (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0) : 0
  }

  destroy() {
    this.deactivate()
    this.releaseNativePlayback()
    webPlayerLog('同步', '销毁 WebViewSyncManager', {})
    try {
      lxmHeadlessServer.send('exitSync', {})
      this.webViewRef.current?.injectJavaScript('window.pauseAudio()')
    } catch {}
    this.syncCallbacks = []
    this.playlist = []
    this.lastDispatchedId = ''
  }
}
