import { forwardRef, useImperativeHandle, useRef, useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import Modal, { type ModalType } from '@/components/common/Modal';
import WebView, { type WebViewNavigation } from 'react-native-webview';
import { useTheme } from '@/store/theme/hook';
import { useStatusbarHeight } from '@/store/common/hook';
import { Icon } from '@/components/common/Icon';
import Text from '@/components/common/Text';
import { toast } from '@/utils/tools';
import CookieManager from '@react-native-cookies/cookies';
import CryptoJS from 'crypto-js';
import { updateSetting } from '@/core/common';
import { log } from '@/utils/log';

// 小米账号登录页，登录后会在 account.xiaomi.com 域下写入
// userId / passToken / ssecurity 等 Cookie，xiaomusic 的 Cookie 登录
// 只需其中的 passToken 与 userId。
const LOGIN_URL = 'https://account.xiaomi.com/';

// serviceLogin 接口地址（换取 MiNA serviceToken 的第一步）
const SL_URL = 'https://account.xiaomi.com/pass/serviceLogin?sid=micoapi&_json=true';

// ★ 关键：serviceLogin / sts 必须带上 miservice（小米官方 APP）的 User-Agent。
// 经 PC 实测（真实账号，2x2 对照实验）确认：当 UA 是「浏览器 / MiHome」类且携带全套护照
// cookie 时，account.xiaomi.com 会返回「第一阶段挑战响应」（location 带 auth、无 nonce/ssecurity）；
// 而只要换成下面这个 APP UA，无论带什么 cookie 都返回含 nonce/ssecurity 的完整响应。
// 因此 serviceLogin / sts 两个隐藏 WebView 统一使用此 UA，才能拿到 nonce/ssecurity。
const UA_MISERVICE =
  'APP/com.xiaomi.mihome APPV/11.3.203 iosPassportSDK/4.2.50 iOS/26.3.1 MK/aVBob25lMTcsMg== DEVT/aVBob25l DEVS/aU9T BRA/QXBwbGU= L/zh_CN';

function getRandom(n: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let s = '';
  for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export interface XiaomiWebLoginModalType {
  show: () => void;
}

const Header = ({ onClose, onLogout }: { onClose: () => void; onLogout: () => void }) => {
  const theme = useTheme();
  const statusBarHeight = useStatusbarHeight();

  return (
    <View style={[styles.header, { height: 56 + statusBarHeight, paddingTop: statusBarHeight, backgroundColor: theme['c-content-background'] }]}>
      <TouchableOpacity onPress={onClose} style={styles.backButton} activeOpacity={0.7}>
        <Icon name="chevron-left" size={26} color={theme['c-font']} />
      </TouchableOpacity>
      <Text size={18} weight="600">小米账号登录</Text>
      <TouchableOpacity onPress={onLogout} style={styles.logoutButton} activeOpacity={0.8}>
        <Icon name="exit" size={14} color="#ffffff" />
        <Text size={14} color="#ffffff" weight="500">退出登录</Text>
      </TouchableOpacity>
    </View>
  );
};

const LoadingSpinner = () => {
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1000,
        useNativeDriver: true,
      })
    ).start();
  }, [spinAnim]);

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View style={[styles.loadingSpinner, { transform: [{ rotate: spin }] }]} />
  );
};

const XiaomiWebLoginModal = forwardRef<XiaomiWebLoginModalType, object>((props, ref) => {
  const modalRef = useRef<ModalType>(null);
  const webViewRef = useRef<WebView>(null);
  // 隐藏 WebView：承担 serviceLogin（读响应体拿 nonce/ssecurity）与 sts（写入 MiNA serviceToken
  // 的 Set-Cookie）两步。它使用 miservice 的 APP UA，并 sharedCookiesEnabled 共享主登录页写入的
  // 护照 Cookie，从而拿到含 nonce/ssecurity 的完整响应（已用 PC 实测验证）。
  const stsWebViewRef = useRef<WebView>(null);
  // sts 页面加载完成后用此 resolve 唤醒等待
  const stsResolveRef = useRef<(() => void) | null>(null);
  // serviceLogin 响应体经隐藏 WebView 注入 JS 读取后 postMessage 回传，用这两个 ref 唤醒等待
  const slResolveRef = useRef<((text: string) => void) | null>(null);
  const slRejectRef = useRef<((e: Error) => void) | null>(null);
  const theme = useTheme();
  const [isLoading, setIsLoading] = useState(true);
  const [webUrl, setWebUrl] = useState(LOGIN_URL);
  const [stsUrl, setStsUrl] = useState('');
  // 隐藏 WebView 的阶段：serviceLogin（读 nonce/ssecurity）→ sts（拿 MiNA serviceToken）
  const [webViewPhase, setWebViewPhase] = useState<'idle' | 'serviceLogin' | 'sts'>('idle');
  const [serviceLoginUrl, setServiceLoginUrl] = useState('');

  useImperativeHandle(ref, () => ({
    show() {
      setIsLoading(true);
      modalRef.current?.setVisible(true);
      setWebUrl(LOGIN_URL);
      setStsUrl('');
      setServiceLoginUrl('');
      setWebViewPhase('idle');
    },
  }));

  const handleClose = useCallback(() => {
    modalRef.current?.setVisible(false);
  }, []);

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    console.log('小米登录: 页面导航状态变化:', navState.url);
    setIsLoading(false);
  };

  const handleLoadStart = () => {
    setIsLoading(true);
  };

  const handleLoadEnd = () => {
    setIsLoading(false);
  };

  // 隐藏 WebView 开始加载
  const handleStsLoadStart = (navState: any) => {
    log.info('[小米登录] 隐藏 WebView onLoadStart phase=', webViewPhase, ' url=', navState?.url?.slice(0, 80));
  };

  // 隐藏 WebView 读 serviceLogin 响应体后，经 postMessage 回传，前缀 'SL:' 表示成功
  const handleWebViewMessage = (event: any) => {
    if (webViewPhase !== 'serviceLogin') return;
    const data: string = event?.nativeEvent?.data || '';
    if (data.startsWith('SL:')) {
      const text = data.slice(3);
      log.info('[诊断] serviceLogin WebView 回传响应体长度=', text.length, ' 前120=', text.slice(0, 120));
      if (slResolveRef.current) {
        const r = slResolveRef.current;
        slResolveRef.current = null;
        r(text);
      }
    }
  };

  // 隐藏 WebView 完成加载。serviceLogin 阶段：注入 JS 读取响应体并 postMessage；
  // sts 阶段：无论最终 HTTP 状态如何，Set-Cookie 通常已写入共享 cookie store，直接唤醒等待。
  const handleStsLoadEnd = (navState?: any) => {
    log.info('[小米登录] 隐藏 WebView onLoadEnd phase=', webViewPhase, ' url=', navState?.url?.slice(0, 80));
    if (webViewPhase === 'serviceLogin') {
      const js = `window.ReactNativeWebView.postMessage('SL:' + (document.body ? document.body.innerText : (document.documentElement ? document.documentElement.innerText : '')));`;
      stsWebViewRef.current?.injectJavaScript(js);
      return;
    }
    if (stsResolveRef.current) {
      const r = stsResolveRef.current;
      stsResolveRef.current = null;
      r();
    }
  };

  // serviceLogin 阶段的错误直接透传给等待方；sts 即便报 ERR_HTTP_RESPONSE_CODE_FAILURE 等错误，
  // Set-Cookie 往往也已下发，因此把 onError 也当作"完成"来唤醒等待，避免流程卡死。
  const handleStsError = (err: any) => {
    log.error('[小米登录] 隐藏 WebView onError phase=', webViewPhase, ' description=', err?.nativeEvent?.description, ' url=', err?.nativeEvent?.url);
    if (webViewPhase === 'serviceLogin') {
      if (slRejectRef.current) {
        const r = slRejectRef.current;
        slRejectRef.current = null;
        r(new Error(err?.nativeEvent?.description || 'serviceLogin WebView error'));
      }
      return;
    }
    if (stsResolveRef.current) {
      const r = stsResolveRef.current;
      stsResolveRef.current = null;
      r();
    }
  };

  // 用隐藏 WebView（miservice APP UA + 自动带全部护照 Cookie）走 serviceLogin + sts，
  // 把 MiNA 的 serviceToken 写入共享 cookie store。对齐 miservice 的 MiAccount（已 PC 验证）。
  // 关键点：
  //   1. ★ UA 必须是 miservice 的 APP UA（见 UA_MISERVICE 注释）：浏览器/MiHome UA + 全套护照
  //      cookie 会被 account.xiaomi.com 判定为「网页登录态」，只返回第一阶段挑战响应（无
  //      nonce/ssecurity）；APP UA 则始终返回完整响应。这是之前反复 401 的真正根因。
  //   2. clientSign = base64(sha1("nonce=" + nonce + "&" + ssecurity))，nonce 是大整数，必须按
  //      原始文本用正则按字符串提取，否则 JSON.parse 在 JS 里丢精度导致签名错误、sts 401。
  //   3. sts 是 GET，仅需 location + clientSign（encodeURIComponent 后再把 %2F 还原成 /），
  //      通过 Set-Cookie 把 MiNA serviceToken 写回 api2.mina.mi.com 域。
  const fetchServiceToken = async (userId: string): Promise<void> => {
    log.info('[小米登录] 隐藏 WebView 加载 serviceLogin（UA=miservice APP，WebView 自动带全部护照 Cookie）');
    // 第一步：隐藏 WebView 加载 serviceLogin，注入 JS 读取响应体（APP UA 下返回含 nonce/ssecurity 的完整响应）
    const slText = await new Promise<string>((resolve, reject) => {
      slResolveRef.current = resolve;
      slRejectRef.current = reject;
      setWebViewPhase('serviceLogin');
      setServiceLoginUrl(SL_URL);
    });
    log.info('[诊断] serviceLogin 原始响应(前250)=', slText.slice(0, 250));
    const s = slText.indexOf('{');
    const e = slText.lastIndexOf('}');
    if (s < 0 || e < 0) throw new Error('serviceLogin 返回格式异常: ' + slText.slice(0, 100));
    const sl = JSON.parse(slText.slice(s, e + 1));
    log.info('[小米登录] serviceLogin code=', sl.code);
    try { log.info('[诊断] 解析后 JSON 全部 key=', JSON.stringify(Object.keys(sl))); } catch {}
    if (sl.code !== 0) throw new Error('serviceLogin 失败: ' + (sl.message || sl.code));
    const { location } = sl;
    // 关键：从原始文本按字符串提取 nonce（大整数，避免 JSON.parse 丢精度）和 ssecurity
    const nonceMatch = slText.match(/"nonce"\s*:\s*(-?\d+)/);
    const nonceStr = nonceMatch ? nonceMatch[1] : String((sl as any).nonce);
    const ssecMatch = slText.match(/"ssecurity"\s*:\s*"([^"]+)"/);
    const ssecStr = ssecMatch ? ssecMatch[1] : (sl as any).ssecurity;
    log.info('[诊断] location=', String(location).slice(0, 150));
    log.info('[诊断] nonce(字符串)=', nonceStr.slice(0, 24), ' ssecurity(前12)=', String(ssecStr).slice(0, 12));
    if (!nonceStr || !ssecStr) {
      throw new Error('serviceLogin 响应缺少 nonce/ssecurity，说明 UA/ Cookie 组合仍触发了第一阶段响应');
    }

    // 对齐 miservice：clientSign = base64(sha1("nonce=" + nonce + "&" + ssecurity))
    const nsec = `nonce=${nonceStr}&${ssecStr}`;
    const clientSign = CryptoJS.enc.Base64.stringify(CryptoJS.SHA1(nsec));
    // JS 的 encodeURIComponent 会编码 '/'，而 Python 的 quote(safe='/') 不会，故把 %2F 还原回 '/'
    const stsUrl = `${location}&clientSign=${encodeURIComponent(clientSign).replace(/%2F/g, '/')}`;
    log.info('[诊断] clientSign(前40)=', clientSign.slice(0, 40));
    log.info('[诊断] stsUrl(前250)=', stsUrl.slice(0, 250));

    // 第二步：隐藏 WebView 加载 sts（纯签名鉴权，等待 Set-Cookie 回写 MiNA serviceToken）
    log.info('[小米登录] 隐藏 WebView 加载 sts（纯签名鉴权，等待 Set-Cookie 回写 MiNA serviceToken）');
    await new Promise<void>((resolve) => {
      stsResolveRef.current = resolve;
      setWebViewPhase('sts');
      setStsUrl(stsUrl);
    });
    log.info('[小米登录] sts 导航完成，MiNA serviceToken 应已写入 cookie store（域=api2.mina.mi.com）');
  };

  const handleGetCookie = async () => {
    console.log('小米登录: 用户手动点击获取Cookie');
    if (!webViewRef.current) return;

    try {
      const cookies = await CookieManager.get(LOGIN_URL, true);
      const cookieString = Object.values(cookies)
        .map(c => `${c.name}=${c.value}`)
        .join('; ');
      console.log('小米登录: CookieManager captured cookies:', cookieString);

      if (!cookieString || cookieString.length < 10) {
        toast('未获取到Cookie，可能是尚未登录成功，请重新登录');
        return;
      }

      // 校验关键字段是否存在，避免拿到登录前的空 cookie
      if (!/passToken=/.test(cookieString) || !/userId=/.test(cookieString)) {
        toast('Cookie 缺少必要字段，请确认已登录成功后再获取');
        return;
      }

      const userId = (cookies as any)['userId']?.value || '';

      // 用隐藏 WebView（miservice APP UA）走 serviceLogin + sts，把 MiNA serviceToken 写入 cookie store
      try {
        await fetchServiceToken(userId);
      } catch (e) {
        log.error('[小米登录] 换取 serviceToken 失败', e);
        console.error('小米登录: 换取 serviceToken 失败', e);
      }

      // sts 回写的 MiNA serviceToken 落在 api2.mina.mi.com 域（已用 PC 验证：
      // location 即 https://api2.mina.mi.com/sts，Set-Cookie 写回该域）。
      // account.xiaomi.com 上的同名 serviceToken 是护照(passport) token（前缀
      // 2.0&V1_passport），不能用于 MiNA，读取时直接跳过。
      const stsUrls = [
        'https://api2.mina.mi.com/sts',
        'https://api2.mina.mi.com',
        'https://sts.api.io.mi.com/sts',
        'https://sts.api.io.mi.com',
        'https://mina.mi.com/sts',
        'https://mina.mi.com',
      ];
      let serviceToken = '';
      let serviceTokenFrom = '';
      for (const u of stsUrls) {
        const c = await CookieManager.get(u, true);
        const keys = c ? Object.keys(c) : [];
        const st = (c as any)?.serviceToken?.value;
        log.info(`[小米登录] 读cookie 域=${u} 全部key=[${keys.join(',')}] serviceToken存在=${!!st} 前缀=${st ? st.slice(0, 18) : '空'} 长度=${st ? st.length : 0}`);
        if (st && !st.startsWith('2.0&V1_passport')) {
          serviceToken = st;
          serviceTokenFrom = u;
          // MiNA 域命中即采用，不再继续
          if (
            u.startsWith('https://api2.mina.mi.com') ||
            u.startsWith('https://sts.api.io.mi.com') ||
            u.startsWith('https://mina.mi.com')
          ) break;
        }
      }
      log.info('[小米登录] 最终选定 serviceToken 长度=', serviceToken.length, ' 来自=', serviceTokenFrom, ' 是否MiNA=', !!serviceToken);

      if (serviceToken) {
        updateSetting({ 'common.xiaomi_cookie': cookieString, 'common.xiaomi_service_token': serviceToken });
        global.app_event.emit('xiaomi-cookie-set', cookieString);
        toast('登录成功，已获取 MiNA serviceToken');
      } else {
        // sts 未回写真正的 MiNA token：清空，避免后续用护照 token 打 MiNA 永远 401
        updateSetting({ 'common.xiaomi_cookie': cookieString, 'common.xiaomi_service_token': '' });
        global.app_event.emit('xiaomi-cookie-set', cookieString);
        toast('已保存账号 Cookie，但 MiNA serviceToken 获取失败，音箱控制暂不可用');
      }
      handleClose();
    } catch (err) {
      console.error('小米登录: Cookie获取失败:', err);
      toast('Cookie获取失败，请手动输入');
    }
  };

  const handleLogout = async () => {
    console.log('小米登录: 用户点击退出登录');
    try {
      await CookieManager.clearAll();
      global.app_event.emit('xiaomi-cookie-set', '');
      updateSetting({ 'common.xiaomi_service_token': '' });
      toast('已退出登录');
      setWebUrl(LOGIN_URL);
    } catch (err) {
      console.error('小米登录: 退出登录失败:', err);
      toast('退出登录失败');
    }
  };

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false}>
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <Header onClose={handleClose} onLogout={handleLogout} />
        <View style={styles.webViewContainer}>
          <WebView
            ref={webViewRef}
            source={{ uri: webUrl }}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadStart={handleLoadStart}
            onLoadEnd={handleLoadEnd}
            javaScriptEnabled={true}
            sharedCookiesEnabled={true}
            userAgent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            style={styles.webView}
          />
          {/* 隐藏的 WebView：先后承担 serviceLogin（读响应体拿 nonce/ssecurity）与 sts
              （写入 MiNA serviceToken 的 Set-Cookie）两个步骤。使用 miservice 的 APP UA
              （UA_MISERVICE），这是 account.xiaomi.com 返回完整响应的必要条件；开启
              sharedCookiesEnabled 确保复用主登录页写入的护照 Cookie，并让 sts 的 Set-Cookie
              进入共享 cookie store，后续 CookieManager.get 才能读到。仅在某个阶段激活时才渲染。 */}
          {webViewPhase !== 'idle' ? (
            <WebView
              ref={stsWebViewRef}
              source={{ uri: webViewPhase === 'serviceLogin' ? serviceLoginUrl : stsUrl }}
              onLoadStart={handleStsLoadStart}
              onLoadEnd={handleStsLoadEnd}
              onError={handleStsError}
              onMessage={handleWebViewMessage}
              javaScriptEnabled={true}
              sharedCookiesEnabled={true}
              userAgent={UA_MISERVICE}
              style={styles.hiddenWebView}
            />
          ) : null}
          {isLoading && (
            <View style={styles.loadingOverlay}>
              <LoadingSpinner />
              <Text size={14} style={{ color: theme['c-font-label'], marginTop: 12 }}>正在加载登录页面...</Text>
            </View>
          )}
        </View>
        <View style={[styles.footer, { backgroundColor: theme['c-content-background'], borderTopColor: theme['c-border'] }]}>
          <View style={[styles.footerCard, { backgroundColor: '#fff5f5', borderColor: '#ffd6d6' }]}>
            <Icon name="help" size={14} color="#ff6b6b" />
            <Text style={[styles.tip, { color: '#ff6b6b' }]} size={13}>请等待登录完全完成后再获取Cookie，否则会获取失败（约等待3秒）</Text>
          </View>
          <TouchableOpacity
            onPress={handleGetCookie}
            style={[styles.getCookieBtn, { backgroundColor: '#ff6900' }]}
            activeOpacity={0.8}
          >
            <Text size={16} color="#ffffff" weight="600">获取Cookie</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
});

export default XiaomiWebLoginModal;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    padding: 8,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#ff6900',
    borderRadius: 16,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  webViewContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
    position: 'relative',
  },
  webView: {
    flex: 1,
  },
  hiddenWebView: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    zIndex: -1,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    zIndex: 100,
  },
  loadingSpinner: {
    width: 40,
    height: 40,
    borderWidth: 3,
    borderColor: '#e8e8e8',
    borderTopColor: '#ff6900',
    borderRadius: 20,
  },
  footer: {
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
  },
  footerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff5f5',
  },
  tip: {
    flex: 1,
  },
  getCookieBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#ff6900',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
});
