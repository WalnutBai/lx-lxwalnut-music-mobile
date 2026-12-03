import { type ComponentProps, type ReactNode, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, AppState, Platform, requireNativeComponent, StyleSheet, Text, View } from 'react-native'
import RNFS from 'react-native-fs'
import { State, usePlaybackState } from 'react-native-track-player'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import Lyric from 'lrc-file-parser'
import useOrientation from '@/hooks/useOrientation'
import { PURE_MUSIC_LYRIC } from '@/core/music/utils'
import { getMvQualities, getMvTargetFromMusicInfo, resolveMvUrl } from '@/core/mv'
import { parseWordLyric } from '@/plugins/lyricWord'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import playerState from '@/store/player/state'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { downloadFile, stopDownload } from '@/utils/fs'
import useFoliaSpectrum from './useFoliaSpectrum'
import { saveFoliaTypographyFromPage, useFoliaTypographyBridge } from './useFoliaTypographyBridge'
import { FOLIA_MV_RESOLUTIONS, type FoliaMvResolution } from './typography'
import {
  buildFoliaLines, FOLIA_MODES, isFoliaExternalPage, isFoliaFirstFrame, readFoliaBackground, type FoliaMessage, type FoliaMode, type FoliaSong,
} from './playback'

export interface FoliaBackground {
  color: string
  opacity: Animated.Value
}

export const FoliaBackgroundContext = createContext<((background: FoliaBackground | null) => void) | null>(null)

export const FOLIA_ORIGIN = 'https://folia.lx.invalid'
export const FOLIA_PAGE = `${FOLIA_ORIGIN}/index.html`
const ORIGIN = FOLIA_ORIGIN
const PAGE = FOLIA_PAGE
const NativeWebView = Platform.OS === 'android' ? requireNativeComponent('LxFoliaWebView') : undefined
type WebViewNativeConfig = NonNullable<ComponentProps<typeof WebView>['nativeConfig']>
export const foliaNativeConfig: WebViewNativeConfig = { component: NativeWebView as WebViewNativeConfig['component'] }
let assetCheck: Promise<boolean> | undefined
const MAX_COVER_BYTES = 5 * 1024 * 1024
let coverDownloadId = 0
let classicRotation: boolean | undefined
const classicRotationListeners = new Set<(enabled: boolean) => void>()

export function setFoliaClassicRotation(enabled: boolean) {
  classicRotation = enabled
  classicRotationListeners.forEach(listener => listener(enabled))
}

export function useFoliaAssets() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (Platform.OS !== 'android') return
    let mounted = true
    assetCheck ??= RNFS.existsAssets('folia/index.html').catch(() => false)
    void assetCheck.then((value) => { if (mounted) setAvailable(value) })
    return () => { mounted = false }
  }, [])
  return available
}

function useCover(uri?: string | null) {
  const [local, setLocal] = useState<{ uri: string; data: string }>()
  useEffect(() => {
    setLocal(undefined)
    if (!uri || !/^(file:\/\/|content:\/\/|\/)/.test(uri)) return
    let current = true
    const path = uri.replace(/^file:\/\//, '')
    void RNFS.stat(path).then((info) => {
      if (Number(info.size) > MAX_COVER_BYTES) return
      return RNFS.readFile(path, 'base64').then((data) => {
        if (current) setLocal({ uri, data: `data:image/jpeg;base64,${data}` })
      })
    }).catch(() => {})
    return () => { current = false }
  }, [uri])
  if (uri?.startsWith('https://') || uri?.startsWith('data:image/')) return uri
  return local && local.uri === uri ? local.data : null
}

export function useFoliaLines(music: ReturnType<typeof usePlayerMusicInfo>, duration: number) {
  const showTranslation = useSettingValue('player.isShowLyricTranslation')
  const showRomanization = useSettingValue('player.isShowLyricRoma')
  const showWords = useSettingValue('player.isEnableWordByWordLyric')
  const subtitleOptions = useSettingValue('playDetail.foliaTypography')?.text
  const useAllTracks = !!subtitleOptions &&
    ((subtitleOptions.subtitleContent !== 'inherit' && subtitleOptions.subtitleContent !== 'none') || !!subtitleOptions.layout)
  return useMemo(() => {
    const { lrc, tlrc, rlrc, lxlrc } = music
    if (!lrc || lrc === PURE_MUSIC_LYRIC) return []
    const parsed = new Lyric({ lyric: lrc, offset: -100 })
    return buildFoliaLines({
      lines: parsed.lines,
      translations: (showTranslation || useAllTracks) && tlrc ? new Lyric({ lyric: lrc, extendedLyrics: [tlrc] }).lines : undefined,
      romanizations: (showRomanization || useAllTracks) && rlrc ? new Lyric({ lyric: lrc, extendedLyrics: [rlrc] }).lines : undefined,
      wordLines: lxlrc && (showWords || lxlrc.startsWith('[lx:force-word]')) ? parseWordLyric(lxlrc) : undefined,
      adjustment: parsed.tags.offset + parsed.offset,
      duration,
    })
  }, [music.lrc, music.tlrc, music.rlrc, music.lxlrc, showTranslation, showRomanization, showWords, useAllTracks, duration])
}

function FoliaPane({ mode, direction, foreground, canSeek, presented, setPresented, opacity }: {
  mode: FoliaMode; direction: 'horizontal' | 'vertical'; foreground: boolean; canSeek: boolean
  presented: boolean; setPresented: (visible: boolean) => void; opacity: Animated.Value
}) {
  const ref = useRef<WebView>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState('')
  const [backgroundWarning, setBackgroundWarning] = useState<string | null>(null)
  const [coverRequest, setCoverRequest] = useState<{ id: number; revision: number } | null>(null)
  const updateBackground = useContext(FoliaBackgroundContext)
  const blendEdges = updateBackground !== null && (direction === 'horizontal' ? 'top-left' as const : true)
  const [backgroundColor, setBackgroundColor] = useState<string | null>(null)
  const [mvResolution, setMvResolution] = useState<FoliaMvResolution | null>(null)
  const [embeddedPage, setEmbeddedPage] = useState<string | null>(null)
  const [spectrumEnabled, setSpectrumEnabled] = useState(false)
  const stamp = useRef({ sequence: 0, revision: 0, musicId: null as string | null, snapshot: null as object | null })
  const music = usePlayerMusicInfo()
  const progress = useProgress()
  const playbackState = usePlaybackState()
  const rate = useSettingValue('player.playbackRate') || 1
  const showTranslation = useSettingValue('player.isShowLyricTranslation')
  const showRomanization = useSettingValue('player.isShowLyricRoma')
  const isDaylight = !useTheme().isDark
  const cover = useCover(music.pic)
  useFoliaSpectrum(ready && !failed && foreground && spectrumEnabled && playbackState === State.Playing, music.id, ref)
  useFoliaTypographyBridge(ref, ready)

  useEffect(() => {
    if (!ready || failed) return
    const apply = (enabled: boolean) => {
      ref.current?.injectJavaScript(`window.lxFoliaClassicRotation?.(${enabled}); true;`)
    }
    classicRotationListeners.add(apply)
    if (classicRotation !== undefined) apply(classicRotation)
    return () => { classicRotationListeners.delete(apply) }
  }, [ready, failed])

  const lines = useFoliaLines(music, progress.maxPlayTime)

  const snapshot = useMemo<Omit<FoliaSong, 'revision'>>(() => ({
    mode, trackId: music.id, duration: progress.maxPlayTime, lines, title: music.name, artist: music.singer,
    album: music.album, cover, isDaylight, blendEdges, canSeek,
    subtitles: showTranslation ? (showRomanization ? 'both' : 'translation') : (showRomanization ? 'romanization' : 'none'),
  }), [mode, progress.maxPlayTime, lines, music.id, music.name, music.singer, music.album, cover, isDaylight, blendEdges, canSeek, showTranslation, showRomanization])

  useEffect(() => {
    if (!ready) return
    const state = stamp.current
    const switched = state.snapshot !== null && state.musicId !== music.id
    const changed = switched || state.snapshot !== snapshot
    if (changed) state.revision++
    const clock = {
      revision: state.revision,
      sequence: ++state.sequence,
      position: switched ? 0 : playerState.progress.nowPlayTime,
      playing: playbackState === State.Playing,
      foreground,
      rate,
    }
    const message: FoliaMessage = changed
      ? { type: 'song', song: { ...snapshot, revision: state.revision }, clock }
      : { type: 'clock', clock }
    state.snapshot = snapshot
    state.musicId = music.id
    ref.current?.injectJavaScript(`window.lxFoliaReceive?.(${JSON.stringify(JSON.stringify(message))}); true;`)
  }, [ready, music.id, snapshot, progress.nowPlayTime, playbackState, foreground, rate])

  useEffect(() => {
    if (!ready || failed || !coverRequest || coverRequest.revision !== stamp.current.revision || !cover?.startsWith('https://')) return
    // Fetch the current song's cover without accepting a URL from the WebView.
    let active = true
    let finished = false
    const path = `${RNFS.CachesDirectoryPath}/folia-cover-${++coverDownloadId}`
    const download = downloadFile(cover, path, {
      connectionTimeout: 8000,
      readTimeout: 8000,
      progressInterval: 150,
      begin: ({ jobId, contentLength }) => { if (contentLength > MAX_COVER_BYTES) stopDownload(jobId) },
      progress: ({ jobId, bytesWritten }) => { if (bytesWritten > MAX_COVER_BYTES) stopDownload(jobId) },
    })
    const reply = (data: string | null) => {
      if (active && coverRequest.revision === stamp.current.revision) {
        ref.current?.injectJavaScript(`window.lxFoliaNomandCover?.(${coverRequest.id},${JSON.stringify(data)}); true;`)
      }
    }
    void download.promise.then(async ({ statusCode, bytesWritten }) => {
      if (!active) return
      if (statusCode < 200 || statusCode >= 300 || bytesWritten <= 0 || bytesWritten > MAX_COVER_BYTES) {
        reply(null)
        return
      }
      const data = await RNFS.readFile(path, 'base64')
      reply(`data:image/jpeg;base64,${data}`)
    }).catch(() => reply(null)).finally(() => {
      finished = true
      void RNFS.unlink(path).catch(() => {})
    })
    return () => {
      active = false
      if (!finished) stopDownload(download.jobId)
    }
  }, [ready, failed, cover, coverRequest])

  useEffect(() => {
    if (!foreground || presented || failed) return
    const timeout = setTimeout(() => {
      setReason(ready ? '8 秒未收到歌词首帧' : '8 秒未收到页面 ready（页面脚本未启动或消息通道被拦）')
      setFailed(true)
    }, 8000)
    return () => clearTimeout(timeout)
  }, [foreground, ready, presented, failed])

  useLayoutEffect(() => {
    if (failed) setPresented(false)
  }, [failed, setPresented])

  useLayoutEffect(() => {
    updateBackground?.(presented && !failed && backgroundColor ? { color: backgroundColor, opacity } : null)
  }, [presented, failed, backgroundColor, opacity, updateBackground])

  useLayoutEffect(() => () => updateBackground?.(null), [updateBackground])

  useEffect(() => {
    if (!ready || !foreground || mvResolution == null || failed) return
    const current = playerState.playMusicInfo.musicInfo
    const info = current && ('progress' in current ? current.metadata.musicInfo : current)
    const target = info && getMvTargetFromMusicInfo(info)
    let active = true
    if (target) {
      const qualities = getMvQualities(target.platform, target.id)
      const quality = qualities.find(item => item.resolution <= mvResolution) ?? qualities[qualities.length - 1]
      if (!quality) return
      void resolveMvUrl(target, quality.resolution).then(url => {
        if (active && stamp.current.musicId === music.id && url.startsWith('https://')) {
          ref.current?.injectJavaScript(`window.lxFoliaVideo?.(${JSON.stringify(music.id)},${JSON.stringify(url)}); true;`)
        }
      }).catch(() => {})
    }
    return () => { active = false }
  }, [ready, foreground, failed, music.id, mvResolution])

  useEffect(() => {
    setFailed(false)
    setReason('')
  }, [mode])

  if (failed) {
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={styles.diag} pointerEvents="none">
          <Text style={styles.diagText}>Folia 未启用：{reason || '未知原因'}</Text>
        </View>
      </View>
    )
  }

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (nativeEvent.url !== PAGE) return
    try {
      const message = JSON.parse(nativeEvent.data)
      if (message.type === 'ready') {
        saveFoliaTypographyFromPage(message.typography, true)
        stamp.current.snapshot = null
        setReady(true)
      } else if (ready && isFoliaFirstFrame(message, stamp.current.revision)) {
        setPresented(true)
      } else if (message.type === 'mv-background' && typeof message.enabled === 'boolean') {
        const resolution = FOLIA_MV_RESOLUTIONS.find((value) => value === message.resolution)
        setMvResolution(message.enabled ? resolution ?? 480 : null)
      } else if (message.type === 'url-background') {
        setEmbeddedPage(isFoliaExternalPage(message.url) ? message.url : null)
      } else if (message.type === 'spectrum-background' && typeof message.enabled === 'boolean') {
        setSpectrumEnabled(message.enabled)
      } else if (message.type === 'background' && ready && blendEdges) {
        const color = readFoliaBackground(message, stamp.current.revision)
        if (color) setBackgroundColor(color)
      } else if (message.type === 'nomand-cover' && ready && Number.isSafeInteger(message.request) &&
        message.revision === stamp.current.revision) {
        setCoverRequest({ id: message.request, revision: message.revision })
      } else if (message.type === 'background-error') {
        const warning = typeof message.message === 'string' ? message.message.slice(0, 140) : null
        if (warning) console.warn('[Folia background]', warning)
        else setCoverRequest(null)
        setBackgroundWarning(warning)
      } else if (message.type === 'error') {
        console.warn('[Folia]', message.message)
        const details = typeof message.message === 'string' && message.message.trim()
        setReason(`页面报错：${details ? details.slice(0, 140) : '渲染脚本未提供错误详情'}`)
        setFailed(true)
      } else if (message.type === 'seek' && canSeek && message.revision === stamp.current.revision &&
        lines.some((line) => line.startTime === message.time)) {
        global.app_event.setProgress(message.time)
      }
    } catch {}
  }

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents={presented ? 'auto' : 'none'}
      importantForAccessibility={presented ? 'auto' : 'no-hide-descendants'}>
      {presented && foreground && embeddedPage && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <WebView
            source={{ uri: embeddedPage }}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url }) => isFoliaExternalPage(url)}
            mixedContentMode="never"
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            thirdPartyCookiesEnabled={false}
            setSupportMultipleWindows={false}
            mediaPlaybackRequiresUserAction
          />
        </View>
      )}
      <WebView
        ref={ref}
        nativeConfig={foliaNativeConfig}
        source={{ uri: PAGE }}
        originWhitelist={[ORIGIN]}
        onMessage={onMessage}
        onLoadStart={() => {
          setReady(false)
          setPresented(false)
          setBackgroundColor(null)
          setBackgroundWarning(null)
          setCoverRequest(null)
        }}
        onError={({ nativeEvent }) => {
          setReason(`WebView 加载错误：${nativeEvent.description || nativeEvent.code || 'unknown'}`)
          setFailed(true)
        }}
        onRenderProcessGone={({ nativeEvent }) => {
          setReason(`WebView 渲染进程退出（didCrash=${nativeEvent.didCrash}）`)
          setFailed(true)
        }}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        style={styles.browser}
        containerStyle={StyleSheet.absoluteFill}
      />
      {backgroundWarning ? (
        <View style={styles.diag} pointerEvents="none">
          <Text style={styles.diagText}>Folia 背景：{backgroundWarning}</Text>
        </View>
      ) : null}
    </Animated.View>
  )
}

export default function FoliaSurface({ direction, active = true, canSeek, children }: {
  direction: 'horizontal' | 'vertical'; active?: boolean; canSeek: boolean; children: ReactNode
}) {
  const orientation = useOrientation()
  const mode = useSettingValue('playDetail.foliaMode')
  const available = useFoliaAssets()
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  const [presented, setPresented] = useState(false)
  const [revealFinished, setRevealFinished] = useState(false)
  const opacity = useRef(new Animated.Value(0)).current
  const mountedMode = useRef<FoliaMode>()
  const selectedMode = active && available && orientation === direction ? FOLIA_MODES.find((id) => id === mode) : undefined
  // Keep the same WebView and its last background when the app is hidden.
  const renderMode = selectedMode && (foreground ? selectedMode : mountedMode.current)

  useLayoutEffect(() => {
    mountedMode.current = renderMode
    if (!renderMode) setPresented(false)
  }, [renderMode])

  useEffect(() => {
    if (!available || mode === 'native') return
    setForeground(AppState.currentState === 'active')
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'))
    return () => sub.remove()
  }, [available, mode])
  const showFolia = !!renderMode && presented

  useLayoutEffect(() => {
    if (!showFolia) {
      opacity.setValue(0)
      setRevealFinished(false)
      return
    }
    const reveal = Animated.timing(opacity, {
      toValue: 1, duration: 180, useNativeDriver: true, isInteraction: false,
    })
    reveal.start(({ finished }) => {
      if (finished) setRevealFinished(true)
    })
    return () => reveal.stop()
  }, [showFolia, opacity])

  return (
    <View style={styles.frame}>
      {showFolia && revealFinished ? null : children}
      {renderMode ? (
        <FoliaPane mode={renderMode} direction={direction} foreground={foreground} canSeek={canSeek}
          presented={showFolia} setPresented={setPresented} opacity={opacity} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  diag: {
    position: 'absolute', top: 10, left: 14, right: 14,
    backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8,
  },
  diagText: { color: '#ffb74d', fontSize: 12, lineHeight: 17 },
  browser: { backgroundColor: 'transparent' },
})
