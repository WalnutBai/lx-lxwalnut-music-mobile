import { type ComponentProps, type Dispatch, type ReactNode, type SetStateAction, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, Platform, requireNativeComponent, StyleSheet, Text, View } from 'react-native'
import RNFS from 'react-native-fs'
import { State, usePlaybackState } from 'react-native-track-player'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import Lyric from 'lrc-file-parser'
import useOrientation from '@/hooks/useOrientation'
import { PURE_MUSIC_LYRIC } from '@/core/music/utils'
import { getMvQualities, getMvTargetFromMusicInfo, resolveMvUrl } from '@/core/mv'
import { parseWordLyric } from '@/plugins/lyricWord'
import { useStatusbarHeight } from '@/store/common/hook'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import playerState from '@/store/player/state'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { downloadFile, stopDownload } from '@/utils/fs'
import { PlayDetailVisibilityContext } from '../visibility'
import useFoliaSpectrum from './useFoliaSpectrum'
import { saveFoliaTypographyFromPage, useFoliaTypographyBridge } from './useFoliaTypographyBridge'
import { FOLIA_MV_RESOLUTIONS, type FoliaMvResolution } from './typography'
import {
  buildFoliaLines, FOLIA_MODES, isFoliaExternalPage, isFoliaFirstFrame, readFoliaBackground, readFoliaEdgeTones,
  type FoliaEdgeTones, type FoliaMessage, type FoliaMode, type FoliaSong,
} from './playback'

export interface FoliaBackground {
  color: string
  edgeTones: FoliaEdgeTones | null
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
let assetStatus: boolean | null = null
const MAX_COVER_BYTES = 5 * 1024 * 1024
let coverDownloadId = 0
let classicRotation: boolean | undefined
const classicRotationListeners = new Set<(enabled: boolean) => void>()

export function setFoliaClassicRotation(enabled: boolean) {
  classicRotation = enabled
  classicRotationListeners.forEach(listener => listener(enabled))
}

function useFoliaAssetStatus() {
  const [available, setAvailable] = useState(() => Platform.OS === 'android' ? assetStatus : false)
  useEffect(() => {
    if (Platform.OS !== 'android') return
    let mounted = true
    assetCheck ??= RNFS.existsAssets('folia/index.html').catch(() => false).then(value => {
      assetStatus = value
      return value
    })
    void assetCheck.then((value) => { if (mounted) setAvailable(value) })
    return () => { mounted = false }
  }, [])
  return available
}

export function useFoliaAssets() {
  return useFoliaAssetStatus() === true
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

type FoliaFrame = { mode: FoliaMode; trackId: FoliaSong['trackId'] }
type FoliaFailure = 'timeout' | 'error' | null

function FoliaPane({ mode, direction, active, foreground, canSeek, immersive, music, frameReady, presented,
  setFrame, failure, setFailure, opacity }: {
  mode: FoliaMode; direction: 'horizontal' | 'vertical'; active: boolean; foreground: boolean; canSeek: boolean; immersive: boolean
  music: ReturnType<typeof usePlayerMusicInfo>; frameReady: boolean; presented: boolean
  setFrame: (frame: FoliaFrame | null) => void; failure: FoliaFailure; setFailure: Dispatch<SetStateAction<FoliaFailure>>
  opacity: Animated.Value
}) {
  const ref = useRef<WebView>(null)
  const [loadCount, setLoadCount] = useState(0)
  const [ready, setReady] = useState(false)
  const [reason, setReason] = useState('')
  const [backgroundWarning, setBackgroundWarning] = useState<string | null>(null)
  const [coverRequest, setCoverRequest] = useState<{ id: number; revision: number } | null>(null)
  const updateBackground = useContext(FoliaBackgroundContext)
  const blendEdges = updateBackground !== null && (direction === 'horizontal' ? 'left' as const : !immersive)
  const statusBarHeight = useStatusbarHeight()
  const statusBarInset = direction === 'horizontal' || immersive ? statusBarHeight : 0
  // The immersive portrait pager starts behind the status bar, so the canvas stays inside it.
  const browserTop = direction === 'horizontal' ? -statusBarInset : 0
  const [backgroundTones, setBackgroundTones] = useState<Omit<FoliaBackground, 'opacity'> | null>(null)
  const [mvResolution, setMvResolution] = useState<FoliaMvResolution | null>(null)
  const [embeddedPage, setEmbeddedPage] = useState<string | null>(null)
  const [spectrumEnabled, setSpectrumEnabled] = useState(false)
  const stamp = useRef({ ready: false, sequence: 0, revision: 0, snapshot: null as Omit<FoliaSong, 'revision'> | null })
  const failed = failure === 'error'
  const visible = active && foreground
  const progress = useProgress(visible)
  const duration = visible ? progress.maxPlayTime : playerState.progress.maxPlayTime
  const playbackState = usePlaybackState()
  const rate = useSettingValue('player.playbackRate') || 1
  const showTranslation = useSettingValue('player.isShowLyricTranslation')
  const showRomanization = useSettingValue('player.isShowLyricRoma')
  const isDaylight = !useTheme().isDark
  const cover = useCover(music.pic)
  useFoliaSpectrum(ready && !failed && presented && visible && spectrumEnabled && playbackState === State.Playing, music.id, ref)
  useFoliaTypographyBridge(ref, ready)

  useEffect(() => {
    if (!loadCount) return
    // Start after a successful navigation so the RN message receiver is attached.
    ref.current?.injectJavaScript('window.lxFoliaStartRequested = true; window.lxFoliaStart?.(); true;')
  }, [loadCount])

  useEffect(() => {
    if (!ready || failed) return
    const apply = (enabled: boolean) => {
      ref.current?.injectJavaScript(`window.lxFoliaClassicRotation?.(${enabled}); true;`)
    }
    classicRotationListeners.add(apply)
    if (classicRotation !== undefined) apply(classicRotation)
    return () => { classicRotationListeners.delete(apply) }
  }, [ready, failed])

  const lines = useFoliaLines(music, duration)

  const snapshot = useMemo<Omit<FoliaSong, 'revision'>>(() => ({
    mode, trackId: music.id, duration, lines, title: music.name, artist: music.singer,
    album: music.album, cover, isDaylight, blendEdges, statusBarInset, canSeek,
    subtitles: showTranslation ? (showRomanization ? 'both' : 'translation') : (showRomanization ? 'romanization' : 'none'),
  }), [mode, duration, lines, music.id, music.name, music.singer, music.album, cover, isDaylight, blendEdges, statusBarInset, canSeek, showTranslation, showRomanization])

  useEffect(() => {
    if (!ready) return
    const state = stamp.current
    const switched = state.snapshot !== null && state.snapshot.trackId !== snapshot.trackId
    const changed = state.snapshot !== snapshot
    if (changed) state.revision++
    const clock = {
      revision: state.revision,
      sequence: ++state.sequence,
      position: switched ? 0 : playerState.progress.nowPlayTime,
      playing: visible && playbackState === State.Playing,
      foreground: visible,
      rate,
    }
    const message: FoliaMessage = changed
      ? { type: 'song', song: { ...snapshot, revision: state.revision }, clock }
      : { type: 'clock', clock }
    state.snapshot = snapshot
    ref.current?.injectJavaScript(`window.lxFoliaReceive?.(${JSON.stringify(JSON.stringify(message))}); true;`)
  }, [ready, snapshot, progress.nowPlayTime, playbackState, visible, rate])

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
    if (!visible || frameReady || presented || failure) return
    const timeout = setTimeout(() => {
      setReason(ready ? '8 秒未收到歌词首帧' : '8 秒未收到页面 ready（页面脚本未启动或消息通道被拦）')
      // The page or Android's visual-state callback may finish after the fallback opens.
      setFailure('timeout')
    }, 8000)
    return () => clearTimeout(timeout)
  }, [visible, ready, frameReady, presented, failure, setFailure])

  useLayoutEffect(() => {
    if (!blendEdges && backgroundTones) setBackgroundTones(null)
    updateBackground?.(presented && blendEdges && backgroundTones ? { ...backgroundTones, opacity } : null)
  }, [presented, blendEdges, backgroundTones, opacity, updateBackground])

  useLayoutEffect(() => () => updateBackground?.(null), [updateBackground])

  useEffect(() => {
    if (!ready || !visible || mvResolution == null || failed) return
    const current = playerState.playMusicInfo.musicInfo
    const info = current && ('progress' in current ? current.metadata.musicInfo : current)
    const target = info && getMvTargetFromMusicInfo(info)
    let currentRequest = true
    if (target) {
      const qualities = getMvQualities(target.platform, target.id)
      const quality = qualities.find(item => item.resolution <= mvResolution) ?? qualities[qualities.length - 1]
      if (!quality) return
      void resolveMvUrl(target, quality.resolution).then(url => {
        if (currentRequest && stamp.current.snapshot?.trackId === music.id && url.startsWith('https://')) {
          ref.current?.injectJavaScript(`window.lxFoliaVideo?.(${JSON.stringify(music.id)},${JSON.stringify(url)}); true;`)
        }
      }).catch(() => {})
    }
    return () => { currentRequest = false }
  }, [ready, visible, failed, music.id, mvResolution])

  useEffect(() => {
    setFailure(null)
    setReason('')
  }, [mode, setFailure])

  const diagnostic = active && failure ? (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[styles.diag, immersive && { top: 10 + statusBarInset }]} pointerEvents="none">
        <Text style={styles.diagText}>{failed ? 'Folia 未启用' : 'Folia 加载超时'}：{reason || '未知原因'}</Text>
      </View>
    </View>
  ) : null
  if (failed) return diagnostic

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (nativeEvent.url !== PAGE) return
    try {
      const message = JSON.parse(nativeEvent.data)
      if (message.type === 'ready') {
        if (stamp.current.ready) return
        stamp.current.ready = true
        stamp.current.snapshot = null
        setReady(true)
        saveFoliaTypographyFromPage(message.typography, true)
      } else if (ready && stamp.current.snapshot && isFoliaFirstFrame(message, stamp.current.revision)) {
        const { mode, trackId } = stamp.current.snapshot
        setFrame({ mode, trackId })
        setFailure(current => current === 'timeout' ? null : current)
      } else if (message.type === 'mv-background' && typeof message.enabled === 'boolean') {
        const resolution = FOLIA_MV_RESOLUTIONS.find((value) => value === message.resolution)
        setMvResolution(message.enabled ? resolution ?? 480 : null)
      } else if (message.type === 'url-background') {
        setEmbeddedPage(isFoliaExternalPage(message.url) ? message.url : null)
      } else if (message.type === 'spectrum-background' && typeof message.enabled === 'boolean') {
        setSpectrumEnabled(message.enabled)
      } else if (message.type === 'background' && ready && blendEdges) {
        const color = readFoliaBackground(message, stamp.current.revision)
        if (color) {
          const edgeTones = direction === 'horizontal' ? readFoliaEdgeTones(message.edgeTones) : null
          setBackgroundTones(previous => previous?.color === color && previous.edgeTones?.join() === edgeTones?.join()
            ? previous
            : { color, edgeTones })
        }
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
        setFailure('error')
      } else if (message.type === 'seek' && canSeek && message.revision === stamp.current.revision &&
        lines.some((line) => line.startTime === message.time)) {
        global.app_event.setProgress(message.time)
      }
    } catch {}
  }

  const browser = (
    <Animated.View style={[StyleSheet.absoluteFill, { top: browserTop, opacity }]} pointerEvents={presented ? 'auto' : 'none'}
      importantForAccessibility={presented ? 'auto' : 'no-hide-descendants'}>
      {presented && visible && embeddedPage && (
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
        onLoad={({ nativeEvent }) => {
          if (nativeEvent.url === PAGE) setLoadCount(count => count + 1)
        }}
        onLoadStart={() => {
          stamp.current.ready = false
          setReady(false)
          setFrame(null)
          setBackgroundTones(null)
          setBackgroundWarning(null)
          setCoverRequest(null)
        }}
        onError={({ nativeEvent }) => {
          setReason(`WebView 加载错误：${nativeEvent.description || nativeEvent.code || 'unknown'}`)
          setFailure('error')
        }}
        onRenderProcessGone={({ nativeEvent }) => {
          setReason(`WebView 渲染进程退出（didCrash=${nativeEvent.didCrash}）`)
          setFailure('error')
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
        <View style={[styles.diag, { top: 10 + statusBarInset }]} pointerEvents="none">
          <Text style={styles.diagText}>Folia 背景：{backgroundWarning}</Text>
        </View>
      ) : null}
    </Animated.View>
  )
  return <>{browser}{diagnostic}</>
}

export default function FoliaSurface({ direction, active = true, canSeek, immersive = false, children }: {
  direction: 'horizontal' | 'vertical'; active?: boolean; canSeek: boolean; immersive?: boolean; children: ReactNode
}) {
  const orientation = useOrientation()
  const mode = useSettingValue('playDetail.foliaMode')
  const available = useFoliaAssetStatus()
  const music = usePlayerMusicInfo()
  const foreground = useContext(PlayDetailVisibilityContext)
  const [frame, setFrame] = useState<FoliaFrame | null>(null)
  const [failure, setFailure] = useState<FoliaFailure>(null)
  const [revealFinished, setRevealFinished] = useState(false)
  const opacity = useRef(new Animated.Value(0)).current
  const mountedMode = useRef<FoliaMode>()
  const selectedMode = orientation === direction ? FOLIA_MODES.find((id) => id === mode) : undefined
  // Keep the same WebView and its last background when the app is hidden.
  const renderMode = selectedMode && available === true ? (foreground ? selectedMode : mountedMode.current) : undefined

  useLayoutEffect(() => {
    mountedMode.current = renderMode
    if (!renderMode) {
      setFrame(null)
      setFailure(null)
    }
  }, [renderMode])

  const frameReady = !!frame && frame.mode === renderMode && frame.trackId === music.id
  const showFolia = !!renderMode && active && !failure && (frameReady || (!!frame && revealFinished))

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
      {!selectedMode || available === false || failure ? children : null}
      {renderMode ? (
        <FoliaPane mode={renderMode} direction={direction} active={active} foreground={foreground} canSeek={canSeek} immersive={immersive}
          music={music} frameReady={frameReady} presented={showFolia} setFrame={setFrame}
          failure={failure} setFailure={setFailure} opacity={opacity} />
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
