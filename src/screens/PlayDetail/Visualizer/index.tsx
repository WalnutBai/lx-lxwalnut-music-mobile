import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View, StatusBar, BackHandler } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { usePlayMusicInfo } from '@/store/player/hook'
import { setComponentId, removeComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { WebViewSyncManager } from './WebViewSyncManager'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { webPlayerLog } from '@/utils/webPlayerLog'

const WEBVIEW_ASSETS = 'file:///android_asset/sonic-topography/index.html'

// 注入 WebView 的渲染探测脚本：检测 <canvas> 与 WebGL 是否可用，
// 用于上报 Web 播放器「渲染状态」（地形可视化依赖 WebGL，部分机型 WebGL 不可用即无法渲染）。
const RENDER_DETECT_SCRIPT = `
(function(){
  var done = false;
  var start = Date.now();
  function check(){
    if (done) return;
    // ⚠️ 必须用【独立探针 canvas】检测 WebGL，绝不调用 Web 播放器自身 canvas.getContext——
    // 同一 canvas 上 webgl1/webgl2 上下文互斥，抢先占用会让 sonic-topography 创建上下文返回
    // null 而进入错误循环、地形永远渲染不出来（即「界面不渲染」的根因）。
    var probe = document.createElement('canvas');
    var gl = null;
    try { gl = probe.getContext('webgl') || probe.getContext('experimental-webgl'); } catch(e){}
    var c = document.querySelector('canvas');
    var hasCanvas = !!(c && c.width > 0 && c.height > 0);
    if (gl && hasCanvas) {
      done = true;
      try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'rendered', ok:true, w:c.width, h:c.height})); } catch(e){}
      return;
    }
    if (Date.now() - start > 6000) {
      done = true;
      var reason = !gl ? 'webgl-unavailable' : 'no-canvas';
      try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'rendered', ok:false, reason:reason})); } catch(e){}
      return;
    }
    setTimeout(check, 200);
  }
  check();
})();
`

export default memo(({ componentId }: { componentId: string }) => {
  const webViewRef = useRef<WebView>(null)
  const syncRef = useRef<WebViewSyncManager | null>(null)
  const [ready, setReady] = useState(false)
  const [jsReady, setJsReady] = useState(false)
  const playMusicInfo = usePlayMusicInfo()
  const lastTrackRef = useRef('')
  // Web 播放器常驻常亮（类比视频播放），本屏独立持有，卸载时仅在「是自己点亮」才释放，
  // 避免清掉 PlayDetail 通过 playDetail.isKeepAwake 已点亮的状态。
  const keptAwakeByThisRef = useRef(false)

  useEffect(() => {
    webPlayerLog('页面', 'Web播放器页面打开', { componentId })
    setComponentId(COMPONENT_IDS.visualizer, componentId)
    return () => { removeComponentId(componentId) }
  }, [componentId])

  // Web 播放器界面：进入即保持屏幕常亮，类比视频播放；退出时若由本屏点亮则释放。
  useEffect(() => {
    if (!(global as any).lx?.isScreenKeepAwake) {
      screenkeepAwake()
      keptAwakeByThisRef.current = true
    }
    return () => {
      if (keptAwakeByThisRef.current) {
        screenUnkeepAwake()
        keptAwakeByThisRef.current = false
      }
    }
  }, [])

  useEffect(() => {
    syncRef.current = new WebViewSyncManager(webViewRef)
    // 进入 Web 播放页立即终止主进程播放 —— 不能等 WebView 加载完（ready/jsReady
    // 要等页面 onLoadEnd + bundle 执行，通常几百毫秒起），否则那段时间原生仍在出声。
    syncRef.current.activate()
    return () => {
      webPlayerLog('页面', '页面卸载，释放资源')
      try {
        webViewRef.current?.injectJavaScript('window.pauseAudio&&window.pauseAudio()')
      } catch {}
      syncRef.current?.destroy()
      syncRef.current = null
    }
  }, [])

  useEffect(() => {
    const onBackPress = () => {
      webPlayerLog('页面', '用户返回，暂停音频并释放接管')
      try {
        webViewRef.current?.injectJavaScript('window.pauseAudio&&window.pauseAudio()')
      } catch {}
      syncRef.current?.destroy()
      setTimeout(() => {
        Navigation.pop(componentId)
      }, 150)
      return true
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => sub.remove()
  }, [componentId])

  useEffect(() => {
    if (!ready || !jsReady) return
    syncRef.current?.setReady(true)
    const t1 = setTimeout(() => syncRef.current?.onTrackChanged(), 500)
    return () => { clearTimeout(t1) }
  }, [ready, jsReady])

  useEffect(() => {
    if (!ready || !jsReady || !playMusicInfo) return
    const key = `${playMusicInfo.musicInfo?.name || ''}_${playMusicInfo.musicInfo?.singer || ''}`
    if (key !== lastTrackRef.current && key !== '_') {
      lastTrackRef.current = key
      setTimeout(() => syncRef.current?.onTrackChanged(), 100)
    }
  }, [playMusicInfo, ready, jsReady])

  const onMsg = useCallback((e: WebViewMessageEvent) => { syncRef.current?.handleWebViewMessage(e) }, [])
  const onLoadEnd = useCallback(() => { setReady(true) }, [])
  const onReady = useCallback(() => setJsReady(true), [])

  useEffect(() => { syncRef.current?.addSyncCallback((t) => { if (t === 'ready') onReady() }) }, [onReady])

  return (
    <View style={s.root}>
      <StatusBar hidden />
      <WebView
        ref={webViewRef}
        source={{ uri: WEBVIEW_ASSETS, headers: { 'Cache-Control': 'no-cache' } }}
        style={s.wv}
        onMessage={onMsg}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        automaticallyAdjustContentInsets={false}
        mixedContentMode="always"
        originWhitelist={['*']}
        allowFileAccess
        allowUniversalAccessFromFileURLs
        onLoadEnd={onLoadEnd}
        setWebContentsDebuggingEnabled
        androidLayerType="hardware"
        injectedJavaScript={RENDER_DETECT_SCRIPT}
      />
    </View>
  )
})

const s = createStyle({ root: { flex: 1, backgroundColor: '#000' }, wv: { flex: 1 } })
