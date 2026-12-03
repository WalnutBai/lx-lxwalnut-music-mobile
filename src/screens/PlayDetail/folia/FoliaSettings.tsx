import { useEffect, useRef, useState } from 'react'
import { Modal, PermissionsAndroid, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import { State, usePlaybackState } from 'react-native-track-player'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import { updateSetting } from '@/core/common'
import { toggleDesktopLyricLock } from '@/core/desktopLyric'
import { play, pause } from '@/core/player/player'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { useTheme } from '@/store/theme/hook'
import { FOLIA_MODES, normalizeFoliaRandomModes } from './playback'
import { FOLIA_ORIGIN, FOLIA_PAGE, foliaNativeConfig, setFoliaClassicRotation, useFoliaAssets, useFoliaLines } from './FoliaSurface'
import { saveFoliaTypographyFromPage, useFoliaTypographyBridge } from './useFoliaTypographyBridge'

const PAGE = `${FOLIA_PAGE}?settings`

export function useFoliaSettings() {
  const [visible, setVisible] = useState(false)
  const available = useFoliaAssets()
  const desktopEnabled = useSettingValue('desktopLyric.enable')
  const desktop = useRef<DesktopLyricEnableType>(null)

  if (!available) {
    return {
      active: desktopEnabled,
      onPress: () => desktop.current?.setEnabled(!desktopEnabled),
      onLongPress: () => {
        const isLock = !settingState.setting['desktopLyric.isLock']
        void toggleDesktopLyricLock(isLock).then(() => {
          updateSetting({ 'desktopLyric.isLock': isLock })
        })
      },
      panel: <DesktopLyricEnable ref={desktop} />,
    }
  }

  return {
    active: true,
    accessibilityLabel: 'Folia 设置',
    onPress: () => setVisible(true),
    panel: visible ? <FoliaSettings onClose={() => setVisible(false)} available={available} /> : null,
  }
}

function FoliaSettings({ onClose, available }: { onClose: () => void; available: boolean }) {
  const web = useRef<WebView>(null)
  const theme = useTheme()
  const mode = useSettingValue('playDetail.foliaMode')
  const random = useSettingValue('playDetail.foliaRandom')
  const pool = useSettingValue('playDetail.foliaRandomModes')
  const { width, height } = useWindowDimensions()
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const music = usePlayerMusicInfo()
  const progress = useProgress(mode === 'kinetic')
  const playing = usePlaybackState() === State.Playing
  const lines = useFoliaLines(music, progress.maxPlayTime)
  const translation = useSettingValue('player.isShowLyricTranslation')
  const romanization = useSettingValue('player.isShowLyricRoma')
  useFoliaTypographyBridge(web, ready)

  useEffect(() => {
    if (!available || ready || failed) return
    const timeout = setTimeout(() => setFailed(true), 10000)
    return () => clearTimeout(timeout)
  }, [available, ready, failed])

  useEffect(() => {
    if (!ready) return
    const options = { mode, random, pool: normalizeFoliaRandomModes(pool), isDaylight: !theme.isDark, translation, romanization }
    web.current?.injectJavaScript(`window.lxFoliaSettings?.(${JSON.stringify(options)}); true;`)
  }, [ready, mode, random, pool, theme.isDark, translation, romanization])

  useEffect(() => {
    if (!ready || mode !== 'kinetic') return
    const song = { trackId: music.id, title: music.name, artist: music.singer, album: music.album, duration: progress.maxPlayTime, lines }
    web.current?.injectJavaScript(`window.lxFoliaEditorSong?.(${JSON.stringify(song)}); true;`)
  }, [ready, mode, music.id, music.name, music.singer, music.album, progress.maxPlayTime, lines])

  useEffect(() => {
    if (!ready || mode !== 'kinetic') return
    web.current?.injectJavaScript(`window.lxFoliaEditorClock?.(${progress.nowPlayTime},${playing}); true;`)
  }, [ready, mode, progress.nowPlayTime, playing])

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (nativeEvent.url !== PAGE) return
    try {
      const message = JSON.parse(nativeEvent.data)
      if (message.type === 'settings-ready') {
        saveFoliaTypographyFromPage(message.typography, true)
        setReady(true)
      } else if (message.type === 'settings-typography') {
        saveFoliaTypographyFromPage(message.typography)
      } else if (message.type === 'settings-classic-rotation' && typeof message.enabled === 'boolean') {
        setFoliaClassicRotation(message.enabled)
      } else if (message.type === 'settings-machi-camera' && mode === 'machi') {
        onClose()
      } else if (message.type === 'settings-mode') {
        if (message.mode === 'random') {
          updateSetting({ 'playDetail.foliaRandom': true })
        } else {
          const selected = message.mode === 'native' ? 'native' : FOLIA_MODES.find(id => id === message.mode)
          if (selected) updateSetting({ 'playDetail.foliaMode': selected, 'playDetail.foliaRandom': false })
        }
      } else if (message.type === 'settings-pool' && Array.isArray(message.pool)) {
        const valid = FOLIA_MODES.filter(id => message.pool.includes(id))
        if (valid.length) updateSetting({ 'playDetail.foliaRandomModes': valid })
      } else if (message.type === 'settings-spectrum-permission') {
        void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
          title: '启用 Folia 实时频谱',
          message: 'Android 需要录音权限才能读取本应用音乐播放器的频谱。Folia 只读取播放会话。',
          buttonPositive: '继续',
          buttonNegative: '取消',
        }).then(result => {
          web.current?.injectJavaScript(`window.lxFoliaSpectrumPermission?.(${result === PermissionsAndroid.RESULTS.GRANTED}); true;`)
        }).catch(() => {})
      } else if (message.type === 'settings-subtitles') {
        if (typeof message.translation === 'boolean' && typeof message.romanization === 'boolean') {
          updateSetting({ 'player.isShowLyricTranslation': message.translation, 'player.isShowLyricRoma': message.romanization })
        }
      } else if (mode === 'kinetic' && message.type === 'editor-seek' && Number.isFinite(message.time)) {
        global.app_event.setProgress(Math.max(0, Math.min(progress.maxPlayTime, message.time)))
      } else if (mode === 'kinetic' && message.type === 'editor-playing' && typeof message.playing === 'boolean') {
        if (message.playing) play()
        else void pause()
      } else if (message.type === 'error') {
        setFailed(true)
      }
    } catch {}
  }

  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose} supportedOrientations={[
      'portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right',
    ]}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="关闭 Folia 设置" />
        <View style={[styles.panel, { height: width > height ? '93%' : '78%', backgroundColor: theme['c-content-background'] }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme['c-font'] }]}>Folia 设置</Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
              <Text style={{ color: theme['c-font'] }}>完成</Text>
            </Pressable>
          </View>
          {!available || failed ? (
            <Text style={[styles.message, { color: theme['c-font'] }]}>此版本无法加载 Folia 设置</Text>
          ) : (
            <WebView
              ref={web}
              nativeConfig={foliaNativeConfig}
              source={{ uri: PAGE }}
              originWhitelist={[FOLIA_ORIGIN]}
              onMessage={onMessage}
              onLoadStart={() => setReady(false)}
              onError={() => setFailed(true)}
              onRenderProcessGone={() => setFailed(true)}
              mixedContentMode="never"
              allowFileAccess={false}
              setSupportMultipleWindows={false}
              style={styles.browser}
            />
          )}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', padding: 12, backgroundColor: 'rgba(0,0,0,0.28)' },
  panel: { borderRadius: 20, overflow: 'hidden' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8, minHeight: 48 },
  title: { fontSize: 18, fontWeight: '600' },
  message: { padding: 20 },
  browser: { backgroundColor: 'transparent' },
})
