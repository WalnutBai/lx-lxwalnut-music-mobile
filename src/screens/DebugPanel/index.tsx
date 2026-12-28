import { localizeZhTw } from '@/lang/zhTw'
import { memo, useState, useEffect, useCallback } from 'react'
import { ScrollView, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import Text from '@/components/common/Text'
import Section from '@/screens/Home/Views/Setting/components/Section'
import SwitchItem from '@/screens/Home/Views/Setting/components/SwitchItem'
import SelectItem from '@/screens/Home/Views/Setting/components/SelectItem'
import InputRowItem from '@/screens/Home/Views/Setting/components/InputRowItem'
import Button from '@/screens/Home/Views/Setting/components/Button'
import SettingRow from '@/screens/Home/Views/Setting/components/SettingRow'
import Header from './Header'
import LiquidGlassSettings from '@/screens/Home/Views/Setting/settings/Player/LiquidGlassSettings'

import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { createStyle, toast } from '@/utils/tools'
import { setLogFilter } from '@/utils/debugLog'
import { saveLocalAnnouncementId, getLocalAnnouncementId } from '@/utils/data'
import { updateSetting, setComponentId, removeComponentId } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { recheckAllQualities } from '@/screens/Home/Views/LocalMusic/store'
import wyApi from '@/utils/musicSdk/wy/user'
import { renewCurrentQQAccount } from '@/core/platformAccount'
import { getPlayStatsRange, flushPlayStats } from '@/core/player/playStatsStore'
import { COMPONENT_IDS } from '@/config/constant'
import announcementActions from '@/store/announcement/action'
import { loadAboutConfigOverride, saveAboutConfigOverride } from '@/core/aboutConfig'
import { recheckAnnouncement } from '@/core/announcement'
import { checkUpdate } from '@/core/version'
import { getRealAndroidApi, getFakeAndroidApi, setFakeAndroidApi } from '@/utils/androidVersion'
import { simulateWebDAVConflicts, clearSimulatedWebDAVConflicts } from '@/core/sync/webdavSync'

const STORAGE_KEY = 'debug_panel_log_filters'
const STORAGE_KEY_VERSION = 'debug_custom_version'
const STORAGE_KEY_ANNOUNCEMENT_ID = 'debug_custom_announcement_id'
const STORAGE_KEY_PLAYER_DEBUG = 'debug_player_mode'

type DebugCacheMode = 'none' | 'force-expire' | 'force-valid'
const CACHE_MODES: { key: DebugCacheMode; label: string; desc: string }[] = [
  {
    key: 'force-expire',
    label: '强制过期',
    desc: '验证修复路径：探活判定失效后清除缓存，并从同一音源重新获取',
  },
  {
    key: 'force-valid',
    label: '模拟失效响应',
    desc: '复现缺陷路径：探活判定有效，过期地址进入播放链路，触发跨平台切换',
  },
]
const CACHE_MODE_OPTIONS = [
  { id: 'none', label: '标准' },
  ...CACHE_MODES.map((m) => ({ id: m.key, label: m.label })),
] as { id: string; label: string }[]

interface LogToggle {
  key: string
  label: string
  description: string
}

const LOG_TOGGLES: LogToggle[] = [
  { key: 'source_test', label: '音源测试日志', description: '控制音源测试模块日志输出' },
  {
    key: 'source_test_detail',
    label: '音源测试详情',
    description: '输出详细测试数据；关闭时隐藏音源地址，仅保留结果摘要',
  },
  {
    key: 'player_quality',
    label: '播放器音质策略日志',
    description: '控制播放策略与音质验证日志输出',
  },
  { key: 'local_quality', label: '本地音质识别日志', description: '控制本地音质识别模块日志输出' },
  { key: 'play_stats', label: '听歌统计日志', description: '控制听歌统计模块日志输出' },
  { key: 'playlist_load', label: '歌单加载日志', description: '控制歌单加载模块日志输出' },
  {
    key: 'lyric',
    label: '歌词日志',
    description: '输出完整歌词内容、解析行数与纯音乐占位处理结果',
  },
]

const loadToggles = async (): Promise<Record<string, boolean>> => {
  const defaults = LOG_TOGGLES.reduce<Record<string, boolean>>((values, item) => {
    values[item.key] = item.key !== 'source_test_detail'
    return values
  }, {})
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) return { ...defaults, ...JSON.parse(saved) }
  } catch {}
  return defaults
}

const DebugPanel = memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = useCallback((v: number) => Math.round(v * k), [k])

  const [loaded, setLoaded] = useState(false)
  const [customVersion, setCustomVersion] = useState('')
  const [customAnnouncementId, setCustomAnnouncementId] = useState('')
  const [currentLocalId, setCurrentLocalId] = useState<string | null>(null)
  const [aboutGroupId, setAboutGroupId] = useState('')
  const [aboutShowSponsor, setAboutShowSponsor] = useState(false)
  const [playerDebugEnabled, setPlayerDebugEnabled] = useState(false)
  const [fakeApi, setFakeApi] = useState('')
  const [realApi, setRealApi] = useState(0)
  const [qualityRecheckState, setQualityRecheckState] = useState<'idle' | 'running' | 'done'>(
    'idle'
  )
  const [qualityRecheckMsg, setQualityRecheckMsg] = useState('')
  const [ckRefreshState, setCkRefreshState] = useState<'idle' | 'running'>('idle')
  const [ckRefreshMsg, setCkRefreshMsg] = useState('')
  const debugLyricOverlay = useSettingValue('player.debugLyricOverlay') as boolean
  const isEnableSoundSetting = useSettingValue('player.isEnableSoundSetting') as boolean
  const showRelaySetting = useSettingValue('debug.showRelaySetting') as boolean
  const showLiquidGlass = useSettingValue('debug.showLiquidGlass') === true
  const showCkRefresh = useSettingValue('debug.showCkRefresh') as boolean
  const debugCacheMode = (useSettingValue('player.debugCacheMode') ?? 'none') as DebugCacheMode
  const debugInjectFakeUrl = useSettingValue('player.debugInjectFakeUrl') as boolean
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const [toggles, setToggles] = useState<Record<string, boolean>>({})

  useEffect(() => {
    setComponentId(COMPONENT_IDS.DEBUG_PANEL, componentId)
    const load = async () => {
      try {
        const [savedToggles, savedVersion, savedAnnouncementId, localId, playerDebug, fake] =
          await Promise.all([
            loadToggles(),
            AsyncStorage.getItem(STORAGE_KEY_VERSION),
            AsyncStorage.getItem(STORAGE_KEY_ANNOUNCEMENT_ID),
            getLocalAnnouncementId(),
            AsyncStorage.getItem(STORAGE_KEY_PLAYER_DEBUG),
            getFakeAndroidApi().catch(() => null),
          ])
        setToggles(savedToggles)
        setCustomVersion(savedVersion || '')
        setCustomAnnouncementId(savedAnnouncementId || '')
        setCurrentLocalId(localId)
        setPlayerDebugEnabled(playerDebug === 'true')
        setFakeApi(fake == null ? '' : String(fake))
        setRealApi(getRealAndroidApi())
        const aboutOverride = await loadAboutConfigOverride()
        if (aboutOverride) {
          setAboutGroupId(aboutOverride.communityGroup?.groupId ?? '')
          setAboutShowSponsor(aboutOverride.showSponsor)
        }
      } catch (error) {
        console.warn('[UI][debug_panel] data_load_failed', error)
      } finally {
        setLoaded(true)
      }
    }
    void load()
    return () => {
      removeComponentId(componentId)
    }
  }, [componentId])

  const handleToggle = useCallback((key: string, value: boolean) => {
    setToggles((current) => ({ ...current, [key]: value }))
    void setLogFilter(key, value)
  }, [])

  const handleSaveVersion = useCallback(
    (text: string, callback: (value: string) => void) => {
      const value = text.trim()
      callback(value)
      if (value === customVersion) return
      setCustomVersion(value)
      if (value) {
        void AsyncStorage.setItem(STORAGE_KEY_VERSION, value)
        toast(`版本号已保存：${value}，重启应用后生效`)
      } else {
        void AsyncStorage.removeItem(STORAGE_KEY_VERSION)
      }
    },
    [customVersion]
  )

  const handleRecheckVersion = useCallback(async () => {
    await checkUpdate(false)
  }, [])

  const handleSaveAnnouncementId = useCallback(
    (text: string, callback: (value: string) => void) => {
      const id = text.trim()
      callback(id)
      if (id === customAnnouncementId) return
      setCustomAnnouncementId(id)
      if (id) {
        void AsyncStorage.setItem(STORAGE_KEY_ANNOUNCEMENT_ID, id)
        saveLocalAnnouncementId(id)
        announcementActions.setLocalAnnouncementId(id)
        setCurrentLocalId(id)
        toast(`本地公告 ID 已设为 ${id}`)
      } else {
        void AsyncStorage.removeItem(STORAGE_KEY_ANNOUNCEMENT_ID)
        saveLocalAnnouncementId(null)
        announcementActions.setLocalAnnouncementId(null)
        setCurrentLocalId(null)
      }
    },
    [customAnnouncementId]
  )

  const handleRecheckAnnouncement = useCallback(async () => {
    await recheckAnnouncement()
    const id = await getLocalAnnouncementId()
    setCurrentLocalId(id)
  }, [])

  const saveAboutOverride = useCallback((groupId: string, showSponsor: boolean) => {
    void saveAboutConfigOverride({ groupId, showSponsor })
  }, [])

  const handleSaveAboutGroupId = useCallback(
    (text: string, callback: (value: string) => void) => {
      const groupId = text.trim()
      callback(groupId)
      if (groupId === aboutGroupId) return
      setAboutGroupId(groupId)
      saveAboutOverride(groupId, aboutShowSponsor)
    },
    [aboutGroupId, aboutShowSponsor, saveAboutOverride]
  )

  const handleAboutSponsorToggle = useCallback(
    (value: boolean) => {
      setAboutShowSponsor(value)
      saveAboutOverride(aboutGroupId, value)
    },
    [aboutGroupId, saveAboutOverride]
  )

  const handleClearAboutOverride = useCallback(async () => {
    await saveAboutConfigOverride(null)
    setAboutGroupId('')
    setAboutShowSponsor(false)
    toast('已清除本地覆盖，重新进入关于页将拉取云端配置')
  }, [])

  const handlePlayerDebugToggle = useCallback((value: boolean) => {
    setPlayerDebugEnabled(value)
    if (value) {
      void AsyncStorage.setItem(STORAGE_KEY_PLAYER_DEBUG, 'true')
    } else {
      void AsyncStorage.removeItem(STORAGE_KEY_PLAYER_DEBUG)
    }
  }, [])

  const handleSaveFakeApi = useCallback(
    (text: string, callback: (value: string) => void) => {
      const trimmed = text.trim()
      if (trimmed === '') {
        callback('')
        if (fakeApi === '') return
        setFakeApi('')
        void setFakeAndroidApi(null)
        return
      }
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n < 1) {
        callback(fakeApi)
        toast('请输入有效的正整数 API Level，例如 28')
        return
      }
      callback(String(n))
      if (String(n) === fakeApi) return
      setFakeApi(String(n))
      void setFakeAndroidApi(n)
      toast(`API Level 模拟：${n}，重启应用后生效`)
    },
    [fakeApi]
  )

  const handleCkRefresh = useCallback(async () => {
    if (ckRefreshState === 'running') return
    setCkRefreshState('running')
    setCkRefreshMsg('')
    try {
      const messages: string[] = []
      if (wyCookie) {
        const result = await wyApi.refreshLoginToken(wyCookie, true)
        messages.push(
          result.skipped ? '网易:已跳过' : result.success ? '网易:续期成功' : '网易:续期失败'
        )
      }
      if (txCookie) {
        const result = await renewCurrentQQAccount()
        let txMsg = 'QQ:续期失败'
        if (result.skipped) {
          txMsg =
            result.reason === 'incomplete'
              ? 'QQ:该凭证类型不支持续期'
              : result.reason === 'no_refresh_key'
                ? 'QQ:缺少续期密钥，需重新登录'
                : 'QQ:已跳过'
        } else if (result.success) {
          txMsg = result.rotated ? 'QQ:续期成功，凭证已更新' : 'QQ:续期成功'
        }
        messages.push(txMsg)
      }
      setCkRefreshMsg(messages.length ? messages.join('  ') : '未登录任何平台账号')
    } catch (error) {
      setCkRefreshMsg(`异常：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setCkRefreshState('idle')
    }
  }, [ckRefreshState, wyCookie, txCookie])

  const handleRecheckAllQualities = useCallback(async () => {
    if (qualityRecheckState === 'running') return
    setQualityRecheckState('running')
    setQualityRecheckMsg('重检进行中，详细日志见控制台')
    try {
      const updated = await recheckAllQualities()
      setQualityRecheckMsg(`重检完成：${updated} 首发生变化，结果已持久化`)
    } catch (e: any) {
      setQualityRecheckMsg(`重检失败：${e?.message ?? e}`)
    } finally {
      setQualityRecheckState('idle')
    }
  }, [qualityRecheckState])

  const handleDumpStats = useCallback(async () => {
    const list = await getPlayStatsRange().catch(error => {
      toast(String(error))
      return null
    })
    if (!list) return
    const byMode: Record<string, number> = {}
    const bySource: Record<string, number> = {}
    for (const i of list) {
      const m = i.mode || 'unknown'
      byMode[m] = (byMode[m] || 0) + 1
      bySource[i.source] = (bySource[i.source] || 0) + 1
    }
    console.log(
      '[PLAYER][stats] summary:',
      JSON.stringify({ total: list.length, byMode, bySource })
    )
    await flushPlayStats()
    toast('摘要已输出到控制台')
  }, [])

  const cacheModeDesc =
    CACHE_MODES.find((m) => m.key === debugCacheMode)?.desc ??
    '标准：不做缓存干预，探活与失效处理按线上逻辑执行'

  const btnRowStyle = [styles.btnRow, { paddingLeft: s(16), marginBottom: s(10) }]
  const resultStyle = { paddingLeft: s(16), marginBottom: s(10), color: theme['c-font-label'] }

  return (
    <PageContent>
      <View style={styles.container}>
        <StatusBar />
        <Header componentId={componentId} title="调试面板" />
        <ScrollView
          style={styles.content}
          contentContainerStyle={{
            paddingHorizontal: s(15),
            paddingTop: s(15),
            paddingBottom: s(24),
          }}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
        >
          {loaded ? (
            <>
              <Section title="运行环境" sectionId="debug_runtime">
                <SettingRow label="版本号覆盖" desc="失焦即保存，重启应用后生效；清空恢复默认" />
                <InputRowItem
                  value={customVersion}
                  label="自定义版本号"
                  placeholder={process.versions.app}
                  onChanged={handleSaveVersion}
                />
                <View style={btnRowStyle}>
                  <Button onPress={handleRecheckVersion}>重新执行版本检测</Button>
                </View>

                <SettingRow label="当前本地公告 ID" desc={currentLocalId || '未设置'} />
                <InputRowItem
                  value={customAnnouncementId}
                  label="公告 ID 覆盖"
                  placeholder={localizeZhTw('输入公告 ID')}
                  onChanged={handleSaveAnnouncementId}
                />
                <View style={btnRowStyle}>
                  <Button onPress={handleRecheckAnnouncement}>重新执行公告检查</Button>
                </View>

                <SettingRow
                  label={`系统 API Level：${realApi}`}
                  desc={realApi >= 29 ? `Android ${realApi - 19}` : 'Android < 10'}
                />
                <InputRowItem
                  value={fakeApi}
                  label="API Level 模拟"
                  placeholder={localizeZhTw('留空恢复真实值')}
                  keyboardType="number-pad"
                  onChanged={handleSaveFakeApi}
                />
                <SettingRow label="模拟说明" desc="重启应用后生效，示例：29 对应 Android 10" />
              </Section>

              <Section title="关于页配置" sectionId="debug_about">
                <SettingRow
                  label="本地覆盖"
                  desc="只在本机生效，优先于云端 publish/about.json；群号留空即不显示交流群"
                />
                <InputRowItem
                  value={aboutGroupId}
                  label="交流群 QQ 号"
                  placeholder={localizeZhTw('留空表示不显示')}
                  keyboardType="number-pad"
                  onChanged={handleSaveAboutGroupId}
                />
                <SwitchItem
                  label="显示赞助入口"
                  desc="关于页顶部「赞助」按钮"
                  value={aboutShowSponsor}
                  onChange={handleAboutSponsorToggle}
                />
                <View style={btnRowStyle}>
                  <Button onPress={handleClearAboutOverride}>清除本地覆盖并重新拉取</Button>
                </View>
              </Section>

              <Section title="播放器与缓存" sectionId="debug_player">
                <SwitchItem
                  label="播放器调试模式"
                  desc="在播放器更多菜单中显示调试入口，支持指定 URL 直接播放"
                  value={playerDebugEnabled}
                  onChange={handlePlayerDebugToggle}
                />
                <SelectItem
                  label="音源缓存探活策略"
                  desc={cacheModeDesc}
                  options={CACHE_MODE_OPTIONS}
                  activeId={debugCacheMode}
                  onSelect={(id) =>
                    updateSetting({ 'player.debugCacheMode': id as DebugCacheMode })
                  }
                />
                <SwitchItem
                  label="注入失效地址"
                  desc="把缓存里的音源地址换成无效地址以模拟过期，与上一项配合可完整复现缺陷链路"
                  value={!!debugInjectFakeUrl}
                  onChange={(value) => updateSetting({ 'player.debugInjectFakeUrl': value })}
                />
              </Section>

              <Section title="实验功能" sectionId="debug_experimental">
                <SwitchItem
                  label="逐字歌词调试"
                  desc="叠加显示字符测量框与已播进度遮罩，用于校验逐字歌词的渲染对齐"
                  value={!!debugLyricOverlay}
                  onChange={(v) => updateSetting({ 'player.debugLyricOverlay': v })}
                />
                <SwitchItem
                  label="转播设置"
                  desc="在播放设置中显示转播配置项"
                  value={showRelaySetting !== false}
                  onChange={(value) => updateSetting({ 'debug.showRelaySetting': value })}
                />
                <SwitchItem
                  label="均衡器"
                  desc="在播放设置中显示均衡器与音效配置入口"
                  value={!!isEnableSoundSetting}
                  onChange={(v) => updateSetting({ 'player.isEnableSoundSetting': v })}
                />
                <SwitchItem
                  label="液态玻璃效果"
                  desc="在播放设置里显示液态玻璃效果整块配置（总开关 / 不透明度 / 投影 / 折射强度 / 底色浓度 / 折射档位）。默认关闭＝正常情况下隐藏"
                  value={showLiquidGlass}
                  onChange={(value) =>
                    updateSetting(
                      value
                        ? { 'debug.showLiquidGlass': true }
                        : {
                            'debug.showLiquidGlass': false,
                            'player.liquidGlassEnabled': false,
                          }
                    )
                  }
                />
                <SwitchItem
                  label="凭证续期调试"
                  desc="启用后显示登录凭证手动续期操作。凭证在应用启动时自动续期，此项仅供调试"
                  value={!!showCkRefresh}
                  onChange={(value) => updateSetting({ 'debug.showCkRefresh': value })}
                />
                {showCkRefresh ? (
                  <>
                    <View style={btnRowStyle}>
                      <Button onPress={handleCkRefresh} disabled={ckRefreshState === 'running'}>
                        {ckRefreshState === 'running' ? '续期中…' : '手动续期登录凭证'}
                      </Button>
                    </View>
                    {ckRefreshMsg ? (
                      <Text size={13} style={resultStyle}>
                        {ckRefreshMsg}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </Section>

              <Section title="WebDAV 冲突测试" sectionId="debug_webdav_conflict">
                <View style={btnRowStyle}>
                  <Button
                    onPress={() => {
                      simulateWebDAVConflicts()
                      toast('已注入模拟冲突，请到 数据管理 > WebDAV 同步 查看')
                    }}
                  >
                    注入极端冲突
                  </Button>
                </View>
                <View style={btnRowStyle}>
                  <Button
                    onPress={() => {
                      clearSimulatedWebDAVConflicts()
                      toast('已清除模拟冲突')
                    }}
                  >
                    清除模拟冲突
                  </Button>
                </View>
              </Section>

              {showLiquidGlass ? (
                <Section title="液态玻璃效果" sectionId="debug_liquid_glass">
                  <View style={{ paddingLeft: s(16) }}>
                    <LiquidGlassSettings bare />
                  </View>
                </Section>
              ) : null}

              <Section title="媒体诊断" sectionId="debug_media">
                <SettingRow
                  label="本地音质重检"
                  desc="逐首重新读取本地歌曲的音质标记，结果持久化保存，详细日志输出至控制台"
                />
                <View style={btnRowStyle}>
                  <Button
                    onPress={handleRecheckAllQualities}
                    disabled={qualityRecheckState === 'running'}
                  >
                    {qualityRecheckState === 'running' ? '重检进行中…' : '执行本地音质重检'}
                  </Button>
                </View>
                {qualityRecheckMsg ? (
                  <Text size={13} style={resultStyle}>
                    {qualityRecheckMsg}
                  </Text>
                ) : null}
              </Section>

              <Section title="统计诊断" sectionId="debug_stats">
                <SettingRow
                  label="听歌统计摘要"
                  desc="输出播放条数、播放模式与音源分组摘要，用于校验在线、本地、Web 与小爱来源的计入情况"
                />
                <View style={btnRowStyle}>
                  <Button onPress={handleDumpStats}>输出听歌统计摘要</Button>
                </View>
              </Section>

              <Section title="控制台日志开关" sectionId="debug_logs">
                {LOG_TOGGLES.map((item) => (
                  <SwitchItem
                    key={item.key}
                    label={item.label}
                    desc={item.description}
                    value={!!toggles[item.key]}
                    onChange={(value) => handleToggle(item.key, value)}
                  />
                ))}
              </Section>
            </>
          ) : null}
        </ScrollView>
      </View>
    </PageContent>
  )
})

export default DebugPanel

const styles = createStyle({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})
