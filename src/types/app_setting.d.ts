import type { I18n } from '@/lang/i18n'
import { NAV_ID_Type } from '@/config/constant.ts'

declare global {
  namespace LX {
    type AddMusicLocationType = 'top' | 'bottom'
    type DownloadFileNameFormat = '歌名 - 歌手' | '歌手 - 歌名' | '歌名'
    /**
     * 侧边栏（抽屉）背景渲染档位：
     * - `standard`：静止时抽屉内保留实时高斯；开合动画期间离开实时光路（原生 `freezeBlur` 帧复用）
     * - `low`：抽屉内永不出现实时高斯（静止也不出现），走一次性静态预模糊位图 / 纯色底
     * ⚠️ `low` 不等于「把背景层整层砍掉」：背景图仍可保留，扣的是每帧重算的高斯。
     * 只影响「抽屉这一层怎么画」，不改写 `theme.blur` / `playDetail.bgStyle` 等既有配置。
     */
    type SidebarPerf = 'standard' | 'low'
    interface PlayDetailProfile {
      playbackRate: number
      lyricProgressEnabled: boolean
      lrcFontSize: number
      lyricAlign: 'center' | 'left' | 'right'
      miniLyricFontSize: number
      miniLyricAlign: 'center' | 'left' | 'right'
      coverSize: number
      coverRadius: number
      coverSpin: boolean
      showPlayerOnLyric: boolean
      showSource: boolean
      showQuality: boolean
      /** 播放详情页歌曲信息区是否显示专辑名（歌手 - 专辑） */
      showAlbumName: boolean
      /** 播放详情页背景不透明度/模糊度是否跟随「主题设置」里的全局值 */
      bgFollowGlobal: boolean
      /** 播放详情页背景不透明度（0–100，每档 1 = 1%），仅 bgFollowGlobal 为 false 时生效 */
      bgPicOpacity: number
      /** 播放详情页背景模糊（0–20，每档 1），仅 bgFollowGlobal 为 false 时生效 */
      bgBlur: number
    }

    type PlayDetailProfiles = Record<
      'v1_portrait' | 'v1_landscape' | 'v2_portrait' | 'v2_landscape',
      PlayDetailProfile
    >

    interface AppSetting {
      version: string
      'version.autoCheckUpdate': boolean
      /**
       * 是否跟随系统切换亮暗主题
       */
      'common.isAutoTheme': boolean
      /**
       * 是否手动使用暗色主题
       */
      'common.isDarkTheme': boolean

      /**
       * 语言id
       */
      'common.langId': I18n['locale'] | null

      /**
       * api id
       */
      'common.apiSource': string
      'common.apiSourceMode': 'global' | 'platform'
      'common.apiSourceBySource': Partial<Record<LX.OnlineSource, string>>

      /**
       * 歌曲分享方式
       */
      'common.shareType': 'system' | 'clipboard'

      /**
       * 是否同意软件协议
       */
      'common.isAgreePact': boolean

      /**
       * 是否在键盘弹出时隐藏播放栏
       */
      'common.autoHidePlayBar': boolean

      /**
       * 抽屉组件弹出方向
       */
      'common.drawerLayoutPosition': 'left' | 'right'

      /**
       * 侧边栏背景渲染档位（低配机开合卡顿时可降到 low）。
       * 与 drawerLayoutPosition / theme.blur / playDetail.bgStyle 正交：
       * 只决定抽屉内背景层「画不画模糊/渐变」，不改写它们的值。
       */
      'common.sidebarPerf': SidebarPerf

      /**
       * 车机模式
       */
      'common.isCarMode': boolean

      /**
       * 启用首页滑动
       */
      'common.homePageScroll': boolean

      /**
       * 是否显示返回按钮
       */
      'common.showBackBtn': boolean

      /**
       * 是否显示退出按钮
       */
      'common.showExitBtn': boolean

      /**
       * 使用系统文件选择器
       */
      'common.useSystemFileSelector': boolean

      /**
       * 本地音乐库：仅扫描文件夹（开启后只读自定义文件夹白名单并忽略排除配置；关闭则全盘扫描，按排除文件夹开关跳过屏蔽目录）
       */
      'common.localMusic.onlyScanFolders': boolean

      /**
       * 本地音乐库：自定义扫描文件夹白名单
       */
      'common.localMusic.scanFolders': string[]

      /**
       * 本地音乐库：屏蔽目录（扫描全程跳过）
       */
      'common.localMusic.blockFolders': string[]

      /**
       * 本地音乐库：时长过滤开关
       */
      'common.localMusic.enableDurationFilter': boolean

      /**
       * 本地音乐库：时长过滤秒数（默认 60，短于此秒数的音频不入库）
       */
      'common.localMusic.minDuration': number

      /**
       * 本地音乐库：使用 Android 媒体库（与自定义文件扫描双模式共存，曲库取并集）
       */
      'common.localMusic.useMediaStore': boolean

      /**
       * 本地音乐库：排除文件夹开关（仅全盘扫描模式生效，开启后跳过「被屏蔽的文件夹」内目录）
       */
      'common.localMusic.blockEnabled': boolean

      /**
       * 网易云音乐 Cookie
       */
      'common.wy_cookie': string
      'common.wy_serpapi_key': string
      /**
       * QQ音乐 Cookie
       */
      'common.tx_cookie': string
      'common.kg_cookie': string
      'common.xiaomusic_did': string
      'common.xiaomusic_last_url': string
      'common.xiaomusic_last_time': number
      'common.xiaomi_cookie': string
      'common.xiaomi_service_token': string
      /**
       * 小爱语音点歌服务开关
       */
      'common.xiaoai_enabled': boolean
      /**
       * 小爱同步服务前台保活（通知栏锁死）开关，默认关闭，仅用户手动开启才挂常驻通知
       */
      'common.xiaomi_keep_alive': boolean

      /**
       * 小爱音箱歌单播放模式：列表循环 / 单曲循环 / 随机播放
       */
      'common.xiaomi_play_mode': 'listLoop' | 'singleLoop' | 'random'

      /**
       * 小爱音箱歌单自动连播：检测到音箱播完当前曲时自动推送下一首
       */
      'common.xiaomi_auto_advance': boolean

      /**
       * 小爱音箱歌单自动连播缓冲（秒）：当前曲时长 + 缓冲秒数后自动播下一首。
       * 缓冲用于吸收网络/解码延迟，避免切歌过早截断。默认 2 秒，用户可自定义（0–60）。
       */
      'common.xiaomi_advance_buffer': number
      /**
       * 小爱协同列表页卡片（播放卡片 / 播放列表卡片）背景不透明度（0-100），
       * 独立于主题的 theme.bottomPlayerBgOpacity 单独调节
       */
      'common.xiaomusic_card_bg_opacity': number
      'common.xiaomi_default_source': 'wy' | 'tx' | 'kg' | 'kw' | 'mg'

      /**
       * 总是保留状态栏高度
       */
      'common.alwaysKeepStatusbarHeight': boolean

      /**
       * 锁定横屏模式
       */
      'common.lockLandscape': boolean

      'common.hideNavigationBar': boolean
      'common.hideStatusBar': boolean

      /**
       * 听歌统计：单曲有效收听秒数阈值，低于该秒数不计入统计（默认 5 秒，可自定义）
       */
      'playStats.minListenSeconds': number
      /**
       * 听歌统计：是否统计在线播放
       */
      'playStats.enableOnline': boolean
      /**
       * 听歌统计：是否统计本地播放（含在线状态下导入的本地歌曲播放）
       */
      'playStats.enableLocal': boolean
      /**
       * 听歌统计：是否统计 Web 播放
       */
      'playStats.enableWeb': boolean
      /**
       * 听歌统计：是否统计小爱音箱推送的播放（`core/init/player/playStats.ts:29` 的 mode→key 表、
       * `PlayStats/views/ConfigView.tsx:19` 的开关都在用它）。默认值一直存在但类型此前漏声明 ——
       * 2026-10-30 补齐（`tsc --noEmit` 的那条 `defaultSetting.ts` TS2353 即由此而来）。
       */
      'playStats.enableXiaoai': boolean
      /** 日志总开关；错误日志与音源测试日志始终保留。 */
      'common.isEnableLog': boolean
      'common.isEnableAccountLog': boolean
      'common.isEnablePlayerLog': boolean
      'common.isEnableSearchLog': boolean
      'common.isEnableSyncLog': boolean
      'common.isEnableXiaoaiLog': boolean
      /** 用户自定义插件（音源脚本）console.log 是否写入日志文件 */
      'common.isEnablePluginLog': boolean
      /** 是否记录原生均衡器与音效日志 */
      'player.isEnableAudioFxLog': boolean

      'common.navStatus': Partial<Record<NAV_ID_Type, boolean>>
      'common.sectionExpandedStatus': Record<string, boolean>

      'common.navOrder': NAV_ID_Type[]
      'common.lastOnlinePlaylistNavId': 'nav_my_playlist' | 'nav_tx_playlist' | 'nav_kg_playlist'
      'common.lastDriveNavId': 'nav_onedrive' | 'nav_webdav'

      /**
       * 主题id
       */
      'theme.id': string

      /**
       * 亮色主题id
       */
      'theme.lightId': string

      /**
       * 暗色主题id
       */
      'theme.darkId': string

      /**
       * 隐藏黑色主题背景
       */
      'theme.hideBgDark': boolean

      /**
       * 动态背景
       */
      'theme.dynamicBg': boolean
      /**
       * 是否将动态歌曲封面背景应用到播放详情页之外
       */
      'theme.dynamicBgGlobal': boolean

      /**
       * 主题模糊渐变：用**当前主题的背景图**（而不是歌曲封面）走播放详情页那条
       * 真高斯模糊 + 上下渐变蒙版的渲染链，作为全局背景。
       *
       * ⚠️ 与 `theme.dynamicBgGlobal` 互斥（二选一），互斥由设置项的 onChange 保证。
       * 播放详情页是唯一有额外门控的消费点：它选了「模糊渐变」档
       * （`playDetail.bgStyle === 'trueGaussianGradient'`）时仍走自己的封面渐变，
       * 其余档位才跟随主题。
       */
      'theme.gradientBg': boolean

      /**
       * 动态背景模糊度（全局背景模糊）。
       * ⚠️ 值域 **0–20**（每档 1），2026-09-19 由 0–10 扩档。
       * 该值直接作为 `blurRadius` 消费（PageContent 的 `BLUR_RADIUS`、各页的
       * `blurRadius={blur}` / `blur={blur}`），**没有归一化换算**，所以只改上限即可；
       * 存量 0–10 的旧值仍落在新值域内，观感不变、无需迁移。
       */
      'theme.blur': number

      /**
       * 全局背景不透明度。
       * ⚠️ 值域 **0–100**（每档 1 = 1%），消费点按 `值 / 100` 换算
       * （PageContent / MusicActionSheet / PlayerPlaylist / DrawerNav / SettingPopup）。
       * 2026-09-19 曾短暂收窄为 0–20（默认 12），同日回退到本档；被那次折算改过的设备
       * 由 `config/setting.ts` 的 `initSetting` 反向还原（判定 `version === '2.1'`）。
       */
      'theme.picOpacity': number

      'theme.customBgPicPath': string

      'theme.sectionOpacity': number

      /**
       * 子容器（卡片内嵌层）背景不透明度，值域 0–100（每档 1 = 1%），消费按 `值 / 100` 换算。
       * 默认值一直在 `config/defaultSetting.ts` 里，类型此前漏声明 —— 2026-10-30 补齐。
       */
      'theme.subContainerOpacity': number

      /**
       * 底层播放器（迷你播放条）背景不透明度。
       * ⚠️ 值域 0–100（每档 1 = 1%），消费点按 `值 / 100` 换算，共 3 处：
       * PlayerBar / FloatingMultiSelectBar / MultipleModeBar。
       * 2026-09-19 默认值由 55 提到 95（存量设备靠 `version < '2.3'` 的迁移跟随）。
       */
      'theme.bottomPlayerBgOpacity': number

      /**
       * 底层播放器（迷你播放条）卡片圆角大小
       */
      'theme.bottomPlayerBgRadius': number

      /**
       * 字体阴影
       */
      'theme.fontShadow': boolean

      /**
       * 横屏界面拉伸（导航延伸到刘海区域）
       */
      'theme.isLandscapeStretch': boolean

      /**
       * 启动时自动播放歌曲
       */
      'player.startupAutoPlay': boolean

      /**
       * 启动后打开歌曲详细界面
       */
      'player.startupPushPlayDetailScreen': boolean

      /**
       * 切歌模式
       */
      'player.togglePlayMethod':
        'listLoop' | 'random' | 'list' | 'singleLoop' | 'heartbeat' | 'none'

      /**
       * 播放音质设置
       */
      'player.playQuality': LX.Quality
      'player.playQualityMode': 'global' | 'platform'
      'player.playQualityBySource': Partial<Record<LX.OnlineSource, LX.Quality>>
      /**
       * 主动转播设置：原平台到目标平台。
       */
      'player.relayEnabled': boolean
      'player.relayBySource': Partial<Record<LX.OnlineSource, LX.OnlineSource | 'none'>>
      /**
       * 下载音质设置
       */
      'download.quality': LX.Quality
      'download.qualityMode': 'global' | 'platform'
      'download.qualityBySource': Partial<Record<LX.OnlineSource, LX.Quality>>

      /**
       * 是否启用上滑播放栏显示播放列表
       */
      'player.isSwipeToShowPlaylist': boolean

      /**
       * 底部播放器封面是否圆形显示
       */
      'player.isCoverCircular': boolean

      /**
       * 悬浮底栏左边距（px，-100~100）：调大左边缘右移、悬浮窗变窄，右侧始终不动；负值时左边缘移出屏幕外
       */
      'player.floatingPlayerLeftMargin': number

      /**
       * 悬浮底栏下边距（px，-100~100）：调大悬浮窗整体上移；负值时下沉移出屏幕外
       */
      'player.floatingPlayerBottomMargin': number

      /**
       * 音量大小
       */
      'player.volume': number

      /**
       * 播放速率
       */
      'player.playbackRate': number

      /**
       * 缓存大小设置 unit MB
       */
      'player.cacheSize': string

      /**
       * 定时暂停播放-倒计时时间
       */
      'player.timeoutExit': string

      /**
       * 定时暂停播放-是否等待歌曲播放完毕再暂停
       */
      'player.timeoutExitPlayed': boolean

      /**
       * 点击相同列表内的歌曲切歌时是否清空已播放列表（随机模式下列表内所有歌曲会重新参与随机）
       */
      'player.isAutoCleanPlayedList': boolean

      /**
       * 其他应用播放声音时是否自动暂停
       */
      'player.isHandleAudioFocus': boolean

      /**
       * 是否启用音频预加载（播放当前歌曲时提前加载下一首歌曲的播放链接）
       */
      'player.isEnableAudioPreload': boolean

      /**
       * 是否显示歌词翻译
       */
      'player.isShowLyricTranslation': boolean

      /**
       * 是否显示歌词罗马音
       */
      'player.isShowLyricRoma': boolean

      /**
       * 歌词是否加粗显示
       */
      'player.isLyricBold': boolean

      /**
       * 是否在通知栏显示歌曲图片
       */
      'player.isShowNotificationImage': boolean

      /**
       * 是否将歌词从简体转换为繁体
       */
      'player.isS2t': boolean

      /**
       * 是否启用蓝牙歌词
       */
      'player.isShowBluetoothLyric': boolean

      /**
       * 是否启用逐字歌词
       */
      'player.isEnableWordByWordLyric': boolean

      /**
       * 是否恢复原版播放器样式（仅保留暂停/下一首按钮，进度条可滑动并内置于播放条）
       */
      'player.isOldPlayerStyle': boolean

      /**
       * 底部播放器布局：true=旧版固定布局（流式占位，内容不被遮挡），false=悬浮胶囊
       */
      'player.isFixedBottomPlayer': boolean

      /**
       * 是否启用自动切换音源（播放失败时自动尝试其他音源）
       */
      'player.enableAutoToggleSource': boolean

      /**
       * 自动切换音源最大重试次数
       */
      'player.toggleSourceMaxRetry': number

      /**
       * 播放失败策略优先级（按顺序执行）
       */
      'player.failureStrategy': string[]

      /**
       * 是否启用播放失败策略
       */
      'player.enableFailureStrategy': boolean

      /**
       * 链接获取等待时长，单位秒。主流程（向插件索取播放链接）单次请求超时，
       * 同时也是同源重取单次的兜底超时。
       */
      'player.mainProcessTimeout': string

      /**
       * 是否启用缓存URL验证（播放前检查缓存URL是否可用）
       */
      'player.enableCacheValidation': boolean

      /**
       * [调试] 缓存探活模式：none=正常 / force-expire=强制过期(验证修复) / force-valid=模拟假200(复现bug)
       */
      'player.debugCacheMode': 'none' | 'force-expire' | 'force-valid'

      /**
       * [调试] 注入假URL：将缓存返回的URL替换为必定失效的假地址，模拟过期
       */
      'player.debugInjectFakeUrl': boolean

      /**
       * [调试] 逐字歌词渲染调试：开启后显示红绿色块辅助定位 clip 遮罩对齐问题
       */
      'player.debugLyricOverlay': boolean
      /** [调试] 汽水音乐总开关；关闭时隐藏并阻断全部汽水业务。 */
      'debug.enableQishui': boolean
      /** [调试] 是否在播放设置中显示转播设置。 */
      'debug.showRelaySetting': boolean
      /** [调试/实验] 是否在歌曲「更多」菜单显示「播放标识」入口（复制各平台歌曲原生 ID）。 */
      'debug.showPlaybackIdentity': boolean
      /** [调试] 凭证续期调试：开启后调试面板实验功能区显示登录凭证手动续期操作。 */
      'debug.showCkRefresh': boolean

      /**
       * [调试/实验] 是否在播放详情页设置弹窗的「背景风格」分组里展开「高级设置」。
       *
       * 展开后多出两块内容（在 `SettingPopup/index.tsx` 里由同一个布尔条件挂载）：
       * 「背景蒙版」（封面主色 / 参考蒙版 / 加强模糊）与「参数调试」（20+ 输入框）。
       * 这两块都是「调功能」的量，常驻会把「背景风格」「跟随全局」「不透明度」
       * 「模糊度」这些日常开关挤出视口，所以默认 `false`（收起）、只在调试面板的实验功能里放行。
       *
       * ⚠️ 与 `playDetail.bgTune`.enabled 是两件事：后者才决定是否接管渲染链，
       * 收起面板不会关掉正在生效的参数，只是不再渲染那些输入框。
       *
       * 它是原始布尔，`mergeSetting` 会走通用分支自动落盘（**不要**加进 `DEEP_KEYS` ——
       * 那是给对象/数组用的）。
       */
      'debug.showBgAdvanced': boolean

      /**
       * [调试] 是否启用音频设置功能（均衡器/音效）。关闭时隐藏设置分组中的「音频设置」入口
       */
      'player.isEnableSoundSetting': boolean

      /**
       * 液态玻璃总开关（真折射效果，仅 Android 13+ 生效，悬浮播放栏）。默认关闭
       */
      'player.liquidGlassEnabled': boolean

      /**
       * 液态玻璃整体不透明度，值域 0~100（/100 换算），默认 100
       */
      'player.liquidGlassOpacity': number

      /**
       * 液态玻璃阴影强度，值域 0~200（/100 缩放投影浓度/大小/下移），默认 100
       */
      'player.liquidGlassShadow': number

      /**
       * 液态玻璃折射预设：halcyon（标准折射）/ soft（柔和折射）/ flat（纯净模糊）
       */
      'player.liquidGlassStyle': 'halcyon' | 'soft' | 'flat'

      /**
       * 液态玻璃折射强度，值域 25~200（/100 换算 ⇒ 0.25~2），默认 100。
       * 与 LE Music 的 `common.liquidGlassEffect` 同义：连续缩放折射带高/位移/模糊/色散四个参数
       */
      'player.liquidGlassEffect': number

      /**
       * 液态玻璃底色浓度，值域 0~150（/100 换算 ⇒ 0~1.5），默认 100。
       * 与 LE Music 的 `common.liquidGlassTintOpacity` 同义：乘在 0.46(亮)/0.58(暗) 基线上
       */
      'player.liquidGlassTintOpacity': number

      /**
       * 播放详情页-歌词对齐方式
       */
      'playDetail.style.align': 'center' | 'left' | 'right'

      /**
       * 播放详情页-迷你歌词对齐方式
       */
      'playDetail.style.miniLyricAlign': 'center' | 'left' | 'right'

      'playDetail.isCoverSpin': boolean

      /**
       * 播放详情页-是否显示实际播放平台
       */
      'playDetail.isShowSource': boolean

      /**
       * 播放详情页-是否显示实际播放音质
       */
      'playDetail.isShowQuality': boolean

      /**
       * 播放详情页-歌曲信息区是否显示专辑名（歌手 - 专辑）
       */
      'playDetail.isShowAlbumName': boolean

      /**
       * 播放详情页样式：样式一为旧UI，样式二和样式三为新UI
       */
      'playDetail.style.newUI': 'v1' | 'v2' | 'v3' | boolean
      /**
       * 播放详情页-封面大小
       */
      'playDetail.style.coverSize': number
      /**
       * 播放详情页-关闭封面旋转时的圆角
       */
      'playDetail.style.coverRadius': number

      /**
       * 播放详情页-迷你歌词字体大小（值/10 = 实际字号）
       */
      'playDetail.style.miniLyricFontSize': number
      /**
       * 播放详情页-歌词页显示播放控制
       */
      'playDetail.isShowPlayerOnLyric': boolean
      /**
       * 竖屏歌词字体大小
       */
      'playDetail.vertical.style.lrcFontSize': number

      /**
       * 横屏歌词字体大小
       */
      'playDetail.horizontal.style.lrcFontSize': number

      /**
       * 播放详情页-是否允许通过歌词调整播放进度
       */
      'playDetail.isShowLyricProgressSetting': boolean

      /**
       * 播放页背景风格：global=跟随全局（主题里的全局背景模糊＋全局背景不透明度），
       * trueGaussianGradient=真高斯模糊加渐变。
       * 'gradient'（旧封面渐变）已下线，仅为兼容既有的渲染分支判断保留，设置项不再产出该值。
       */
      'playDetail.bgStyle': 'global' | 'gradient' | 'trueGaussianGradient'

      /**
       * 播放页「真高斯模糊渐变」档的蒙版预设 —— 只在 `bgStyle === 'trueGaussianGradient'` 时生效。
       *
       * 存在的理由：蒙版（那层竖向渐变）的手感很难靠改代码调准，前两轮按参考实现的 alpha 曲线 /
       * 7 层结构改过，一次「太淡」一次「太浓」，都被判不如原始版本。于是改成把两个**互不干扰的
       * 单变量**做成开关，让用户在自己的设备上直接试，而不是靠猜。
       *
       * - `original`  原始蒙版（浅紫灰 → 近白），默认值，观感与改造前完全一致
       * - `tint`      只换色板：五档的**不透明度与 offset 一个不动**，只把颜色按封面主色的
       *               色相/饱和度重新着色并整体压暗一档（解决「偏亮 / 底部太白」）
       * - `blur`      只加强模糊：模糊下限 16→28dp、增益 4→7（解决「模糊不够强」），蒙版一个不动
       * - `tintBlur`  两者同时开
       * - `reference` 参考实现的**蒙版结构**：把「单层五档灰→白」换成参考的两层竖向渐变
       *               （主渐变 `rawColor → canvasColor` @ `[0,0.34,0.78,1]` + 内容护盾
       *               @ `[0,0.22,0.54,0.82,1]`），颜色由封面主色派生（`mix(raw, 中和色, f)`），
       *               alpha 用参考的原值。**仍然只换蒙版**：模糊强度、柔化层、几何、封面缩放
       *               一个不动，便于与 `original` 直接对比归因。
       * - `referenceBlur` 参考蒙版 + 加强模糊
       */
      'playDetail.bgMaskStyle': 'original' | 'tint' | 'blur' | 'tintBlur' | 'reference' | 'referenceBlur'

      /**
       * 播放页「模糊渐变」档的**取色**开关（是否按当前封面主色重染 ⑤ 主渐变）。
       *
       * 为什么必须是独立布尔、不能塞进 `playDetail.bgMaskStyle`：
       * - 播放页的 effective `maskStyle` 被 `screens/PlayDetail/index.tsx` 的
       *   `maskStyleOverride` 无条件改写成 `'tint'`（`components/PageContent.tsx` 的
       *   `maskStyleIsTintPreset` 判定），`bgMaskStyle` 在播放页**没有可观测效果**，
       *   绑上去会得到一个「按了没反应」的开关；
       * - `bgMaskStyle` 已被归一化白名单收窄成 `original`/`tint` 二值（`config/setting.ts`
       *   的 mergeSetting 段），加第三个枚举值会被当场抹回 `original`。
       *
       * 默认 `true` = 改造前的行为（播放页取色 + 歌词页色板交叉淡入）。
       * 关闭时播放页回落 `core/bgTune.ts` 的 `ORIGINAL_TUNE` 灰紫字面色板。
       *
       * ⚠️ 只在「模糊渐变」档（`playDetail.bgStyle === 'trueGaussianGradient'`）下有意义，
       * 「全局模糊」档不进 `GradientBackground`，界面上该项置灰。
       */
      'playDetail.bgTint': boolean

      /**
       * 播放页「真高斯模糊渐变」档的**参数调试**（动态模板）。
       *
       * 把参考实现 `SkiaBackgroundCanvas` 的 7 层全部摊开成显式参数（模糊半径、降采样、
       * 封面缩放/位移、7 层的颜色与不透明度、两层渐变每档的 alpha 与位置），由用户自己拧到满意。
       * 模型与默认值（＝实际默认模糊界面预设）见 `core/bgTune.ts`；可视化拖拽见
       * `screens/PlayDetail/components/BgTuneDebugOverlay.tsx`。
       *
       * ⚠️ 渲染侧只看「有没有传这份参数」，**不再看 `enabled`**（2026-09-19）：
       * 凡是传了本参数的实例（播放详情页 / 设置面板 / 歌单·专辑·歌手头部）一律用它，
       * 于是「开启模糊界面」与「参数调试里看到的」是同一套观感。
       * `enabled` 现在只是面板上的开关，不再切换渲染链。
       */
      'playDetail.bgTune': import('@/core/bgTune').BgTuneParams

      /**
       * `playDetail.bgTune` 默认值的**版本号**（哨兵键，不参与渲染）。
       *
       * 为什么需要它：`mergeSetting` 对已存在的键只保留存储值、不回落到默认值，
       * 所以改 `core/bgTune.ts` 的 `ORIGINAL_TUNE` 没法传播到已装设备。
       * 读取侧的 `resolveBgTune()`（`store/setting/hook.ts` 的 `useBgTune`）与
       * `initSetting` 的迁移都用它判定「存储里那份参数是哪一版」，落后就换成
       * `cloneOriginalTune()`。
       *
       * ⚠️ 改 `ORIGINAL_TUNE` 时必须同步 +1 `core/bgTune.ts` 的 `BG_TUNE_REV`。
       * ⚠️⚠️ 本键**不在** `config/defaultSetting.ts` 里 —— 一旦写进默认值，
       * `initSetting` 落盘时会给每台设备都补一个当前版本号，读取侧就会把存储里的
       * 旧参数误判成「用户改过的」，版本号彻底失效。它只由「用户真改参数」与
       * `initSetting` 的迁移成对写入。
       */
      'playDetail.bgTuneRev': number

      /**
       * 是否开启「界面调试」—— 在播放详情页上叠一层可拖拽的编辑界面：
       * 每条分隔线对应渐变的一档，上下拖动改该档的位置；拖动两条线之间的「渲染区」可整体平移该区间。
       * 只影响显示，不改渲染逻辑；关掉即回到正常界面。
       */
      'playDetail.bgTuneDebug': boolean

      /**
       * 播放详情页背景的「不透明度 / 模糊度」是否跟随全局
       * （全局值＝主题设置里的 `theme.picOpacity` / `theme.blur`）。
       *
       * 下面两个键都是**派生值**：与 `playDetail.style.coverSize` 等同属「四套独立配置」，
       * 真实数据存在 `playDetail.profiles` 里，由 `PlayDetail/index.tsx` 在进入/旋转时
       * 从当前方向档案同步过来。写入仍然走这两个扁平键（`updateSetting` 会按当前方向
       * 归档到 `playDetail.profiles`，见 `core/playDetailProfile.ts`）。
       */
      'playDetail.bgFollowGlobal': boolean
      /** 播放详情页背景不透明度（0–100，每档 1 = 1%），仅 `playDetail.bgFollowGlobal` 为 false 时生效 */
      'playDetail.bgPicOpacity': number
      /** 播放详情页背景模糊（0–20，每档 1，与全局 `theme.blur` 同域），仅 `playDetail.bgFollowGlobal` 为 false 时生效 */
      'playDetail.bgBlur': number

      /** 播放详情页四套独立配置：样式一/二 × 竖屏/横屏 */
      'playDetail.profiles': PlayDetailProfiles
      /**
       * 播放详情页是否保持屏幕常亮
       */
      'playDetail.isKeepAwake': boolean
      /**
       * 播放详情页模糊渐变是否强制使用 RenderScript 路径（软件降级）。
       * 用于性能对比测试，关闭时走硬件加速（RenderEffect）。
       */
      'playDetail.forceRenderScript': boolean

      /**
       * 是否启用桌面歌词
       */
      'desktopLyric.enable': boolean

      /**
       * 是否锁定桌面歌词
       */
      'desktopLyric.isLock': boolean

      /**
       * 桌面歌词窗口宽度（百分比）
       */
      'desktopLyric.width': number

      /**
       * 桌面歌词最大行数
       */
      'desktopLyric.maxLineNum': number

      /**
       * 桌面歌词是否使用单行显示
       */
      'desktopLyric.isSingleLine': boolean

      /**
       * 桌面歌词是否启用歌词切换动画
       */
      'desktopLyric.showToggleAnima': boolean

      /**
       * 桌面歌词窗口x坐标
       */
      'desktopLyric.position.x': number

      /**
       * 桌面歌词窗口y坐标
       */
      'desktopLyric.position.y': number

      /**
       * 歌词水平对齐方式
       */
      'desktopLyric.textPosition.x': 'left' | 'center' | 'right'

      /**
       * 歌词垂直对齐方式
       */
      'desktopLyric.textPosition.y': 'top' | 'center' | 'bottom'

      /**
       * 桌面歌词字体大小
       */
      'desktopLyric.style.fontSize': number

      /**
       * 桌面歌词字体透明度
       */
      'desktopLyric.style.opacity': number

      /**
       * 桌面歌词未播放字体颜色
       */
      'desktopLyric.style.lyricUnplayColor': string

      /**
       * 桌面歌词已播放字体颜色
       */
      'desktopLyric.style.lyricPlayedColor': string

      /**
       * 桌面歌词字体阴影颜色
       */
      'desktopLyric.style.lyricShadowColor': string

      /**
       * 是否显示热门搜索
       */
      'search.isShowHotSearch': boolean

      /**
       * 是否显示搜索历史
       */
      'search.isShowHistorySearch': boolean

      /**
       * 启用的搜索平台
       */
      'search.enabledSources': Record<string, boolean>

      /**
       * 我的列表 UI 样式：v1=平铺列表, v2=新样式卡片, v3=小爱面板, v4=双 Dock + 五张新页面 + 本地音乐推挤抽屉
       */
      'list.uiLayout': 'v1' | 'v2' | 'v3' | 'v4'
      /*
        首页 / 我的页共用的「顶栏动作」配置（下游 `homeTopBarActionOrder` + `homeHiddenTopBarActions`，
        `DashboardHomeScreen.kt:72-75` 与 `OnlineMineScreen.kt:630-633` 读的是同一套）。

        ⚠️ 存 `string[]` 而不是下游的 CSV 字符串：RN 侧不需要自己解析分隔符（下游要接受 `, ， ; ；` 四种
          并逐项 trim + 小写，那是 DataStore 只能存字符串逼出来的），数组存进来天然没有这类脏值。
        ⚠️ **归一化在读取侧做**（`store/setting/hook.ts` 的 `useHomeTopBarActions`），照下游
          `csvIds(default) = (存储ids + 默认ids).distinct()`：存过的顺序优先，缺的一律追加到末尾。
          不要把归一化结果写回存储 —— 那样用户永远无法"恢复默认顺序"。
        ⚠️ 6 个 id 里上游只有 `analytics` / `download` / `settings` 三个真有对应页面；
          `random` / `ai` / `source` 上游无实现（`navigation.ts` 无对应 push*，首页无"换一批"，全仓无音源切换弹层）。
          渲染方**不许**拿别的图标顶上，这三个要按「未实现」进差异说明。
      */
      'home.topBarActionOrder': string[]
      /** 被隐藏的顶栏动作 id（顺序无关；未知 id 读取时丢弃） */
      'home.hiddenTopBarActions': string[]
      /*
        首页「展示图片」（壁纸卡）的图片 URI（下游 `SettingsManager.KEY_HOME_FEATURE_WALLPAPER_URI`）。
        空串 = 不渲染壁纸卡（下游同语义）；渲染方是 `screens/Home/Vertical/HomePage.tsx` 的 `WallpaperCard`
        （`HomeFeedContent.kt:616-625`，卡在列表里、随内容滚走，不固定占首屏）。
        ⚠️ 本键只是**数据**：写入口（设置页选图）未接之前它恒为空串、壁纸卡不出现，属预期。
      */
      'home.featureWallpaperUri': string
      /**
       * 首页平台胶囊里要隐藏的平台 id（下游 `unifiedSearchHiddenPlatforms`，`HomeFeedContent.kt:144-149`：
       * 过滤后自动切到第一个可见平台）。空数组 = 全部显示。
       * ⚠️ 数组必须进 `config/setting.ts` 的 `DEEP_KEYS`，否则 `mergeSetting` 会跳过它、设置项改了不生效。
       */
      'home.hiddenOnlinePlatforms': OnlineSource[]
      /**
       * 点击歌单、排行榜或搜索结果中的歌曲时，是否将当前结果切换为播放列表
       */
      'list.isClickPlayList': boolean

      /**
       * 是否显示歌曲来源（仅对我的列表有效）
       */
      'list.isShowSource': boolean

      /**
       * 是否显示歌曲专辑名
       */
      'list.isShowAlbumName': boolean

      'list.isShowCover': boolean

      /**
       * 是否使用旧版我的列表抽屉 UI
       */
      'list.isOldMyListUI': boolean

      /**
       * 是否自动恢复列表滚动位置（仅对我的列表有效）
       */
      'list.isSaveScrollLocation': boolean

      /**
       * 添加歌曲到我的列表时的方式
       */
      'list.addMusicLocationType': AddMusicLocationType

      'list.isShowMyListSubMenu': boolean
      'list.isAutoSaveDailyRec': boolean

      'menu.playLater': boolean
      'menu.addTo': boolean
      'menu.share': boolean
      'menu.playMV': boolean
      'menu.songDetail': boolean
      'menu.dislike': boolean

      'menu.downloadOneDrive': boolean
      'menu.downloadWebDav': boolean
      'menu.downloadWyCloud': boolean

      'menu.moveTo': boolean
      'menu.changePosition': boolean
      'menu.changeSource': boolean

      'artistDetail.albumViewMode': 'grid' | 'list'
      /**
       * 是否启用下载
       */
      'download.enable': boolean

      /**
       * 并发下载数量（最大 5）
       */
      'download.concurrentCount': number

      'download.path': string
      /**
       * 文件命名方式
       */
      'download.fileName': '歌名 - 歌手' | '歌手 - 歌名' | '歌名'

      /**
       * 是否写入歌词
       */
      'download.writeLyric': boolean
      /**
       * 是否写入罗马音歌词
       */
      'download.writeRomaLyric': boolean
      /**
       * 是否内嵌歌词到音频文件
       */
      'download.writeEmbedLyric': boolean
      /**
       * 是否写入封面
       */
      'download.writePicture': boolean

      /**
       * 是否写入元数据
       */
      'download.writeMetadata': boolean
      'download.writeAlias': boolean

      /**
       * 是否启用同步
       */
      'sync.enable': boolean
      'sync.webdav.autoSync': boolean
      'sync.webdav.autoSyncFrequency': 'realtime' | 'startup' | 'daily' | 'weekly'
      'sync.webdav.lastAutoSyncDay': string
      'sync.webdav.lastAutoSyncWeek': string
      'sync.webdav.syncLists': boolean
      'sync.webdav.syncPlayStats': boolean
      'sync.webdav.syncDownloadTasks': boolean
      'sync.webdav.syncSettings': boolean
      'sync.webdav.syncThemes': boolean
      'sync.webdav.syncImages': boolean
      'sync.webdav.syncCookies': boolean
      'sync.webdav.syncWebAccounts': boolean
      'sync.webdav.url': string
      'sync.webdav.username': string
      'sync.webdav.password': string
      'sync.webdav.path': string
      'sync.webdav.uploadPath': string
      'sync.webdav.lastSyncTimeLists': number
    }
  }
}
