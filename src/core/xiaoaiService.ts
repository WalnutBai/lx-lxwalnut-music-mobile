/**
 * XiaoAI 语音点歌服务
 *
 * 在后台轮询小米云对话记录，监听用户对小爱同学说的语音指令，
 * 解析指令后通过 lx-x 的多音源搜索能力搜歌并推送到小爱音箱播放。
 *
 * 工作流：
 *   用户说"小爱同学，播放周杰伦的晴天"
 *   → 小米云存储对话
 *   → 本服务轮询对话 API
 *   → 解析指令文本
 *   → 调用 lx-x 音源 SDK 搜索
 *   → 推送到小爱音箱播放
 */

import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { parseVoiceCommand, type VoiceCommand } from '@/utils/voiceCommandHandler'
import { toNewMusicInfo } from '@/utils'
import {
  fetchConversation,
  loginWithCookie,
  getHardwareByDid,
} from '@/core/xiaomusic/xiaomiCloud'
import { pushMusicToXiaomiSpeaker } from '@/core/xiaomusic/push'
import musicSdk from '@/utils/musicSdk'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import BackgroundTimer from 'react-native-background-timer'

/** 默认音源（无前缀时默认网易云） */
const DEFAULT_SOURCE = 'wy'

/** 音源 key → 显示名 */
const SOURCE_NAMES: Record<string, string> = {
  wy: '网易云',
  tx: 'QQ音乐',
  kg: '酷狗',
  kw: '酷我',
  mg: '咪咕',
}

/** 上次处理过的最大记录时间戳（持久化到设置，跨重启去重） */
let latestRecordTime = 0

/** 用户说"酷狗点歌"后等待下一条歌名的待定音源 */
let pendingPlatform = ''

let pollingTimer: number | null = null
let isPolling = false
let lastHardware = ''

/**
 * 获取设备硬件型号，优先从上次结果取。
 */
async function ensureHardware(did: string): Promise<string> {
  if (lastHardware) return lastHardware
  const hw = await getHardwareByDid(did)
  if (hw) lastHardware = hw
  return hw
}

/**
 * 搜索歌曲并推送到音箱。
 * 依次尝试搜索结果，获取到有效 URL 后推送；跳过失效的。
 */
async function searchAndPush(query: string, platform?: string): Promise<void> {
  if (!query) return

  const source = platform || DEFAULT_SOURCE
  const sourceName = SOURCE_NAMES[source] || source
  log.info(`[小爱服务] 🔍 搜索 (${sourceName}): ${query}`)

  if (!musicSdk[source]) {
    log.info(`[小爱服务] ❌ 音源 ${sourceName} 不可用，回退网易云`)
    return searchAndPush(query, DEFAULT_SOURCE)
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    log.info(`[小爱服务] ❌ ${sourceName} 未搜到: ${query}`)
    return
  }

  log.info(`[小爱服务] 📋 ${sourceName} 结果 (共${list.length}条):`)
  for (let i = 0; i < Math.min(list.length, 5); i++) {
    log.info(`  #${i + 1}: ${list[i].name} - ${list[i].singer} | 平台: ${list[i].source || '?'}`)
  }

  for (let i = 0; i < Math.min(list.length, 3); i++) {
    const item = list[i]
    const musicInfo = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
    if (!musicInfo) {
      log.info(`[小爱服务] ⏭️ 跳过 #${i + 1}: ${item.name}（转换失败）`)
      continue
    }
    try {
      await pushMusicToXiaomiSpeaker(musicInfo)
      log.info(`[小爱服务] ✅ 推送成功: ${item.name}`)
      return
    } catch {
      log.info(`[小爱服务] ⏭️ 跳过 #${i + 1}: ${item.name}（获取URL失败）`)
    }
  }

  log.info(`[小爱服务] ❌ ${sourceName} 所有候选均无法获取有效音频`)
}

/**
 * 处理一条语音指令。
 */
async function handleCommand(cmd: VoiceCommand): Promise<void> {
  const src = cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''
  log.info('[小爱服务] 处理指令:', cmd.type, 'query:', cmd.query, src)

  switch (cmd.type) {
    case 'play':
    case 'play_online':
      await searchAndPush(cmd.query, cmd.platform)
      break

    case 'singer_play':
      await searchAndPush(cmd.query, cmd.platform)
      break

    case 'play_next':
    case 'play_prev':
    case 'stop':
    case 'resume':
      // 这些指令使用 push.ts 中的控制功能
      log.info('[小爱服务] 播放控制指令暂由音箱原生处理:', cmd.type)
      break

    case 'set_volume':
      log.info('[小爱服务] 音量控制指令暂由音箱原生处理:', cmd.type, cmd.volume)
      break

    case 'unknown':
      log.info('[小爱服务] 未识别的指令:', cmd.raw)
      break
  }
}

/**
 * 检查是否有新的对话记录，有则处理。
 */
async function pollOnce(): Promise<void> {
  try {
    const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
    const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

    if (!cookie || !did) {
      stopPolling()
      return
    }

    // 获取硬件型号（对话 API 需要）
    const hardware = await ensureHardware(did)
    if (!hardware) {
      log.warn('[小爱服务] 未获取到音箱硬件型号')
      return
    }

    const records = await fetchConversation(hardware)

    let newestTime = latestRecordTime

    for (const rec of records) {
      if (!rec.query) continue
      if (rec.time <= latestRecordTime) continue

      newestTime = Math.max(newestTime, rec.time)
      log.info('[小爱服务] 🎤 语音命令:', rec.query)

      const cmd = parseVoiceCommand(rec.query)

      // 有点歌前缀但没歌名 → 设置音源待定（"酷狗点歌"等待下一条歌名）
      if (cmd.type === 'play' && !cmd.query && cmd.platform) {
        pendingPlatform = cmd.platform
        log.info(`[小爱服务] 📌 音源已切: ${SOURCE_NAMES[cmd.platform] || cmd.platform}，等待歌名`)
        continue
      }

      // 有歌名但没有指定音源 + 有待定音源 → 用待定音源
      if (cmd.type === 'play' && cmd.query && !cmd.platform && pendingPlatform) {
        cmd.platform = pendingPlatform
        pendingPlatform = ''
      }

      // 有待定音源且上一条是 unknown（纯歌名不带前缀）→ 当作搜索
      if (cmd.type === 'unknown' && pendingPlatform && rec.query.length >= 2) {
        cmd.type = 'play'
        cmd.query = rec.query.replace(/的/g, '-')
        cmd.platform = pendingPlatform
        pendingPlatform = ''
      }

      if (cmd.type !== 'unknown') {
        log.info('[小爱服务] 🔍 搜索:', cmd.query, cmd.platform ? `[${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : '')
        await handleCommand(cmd)
      } else {
        log.info('[小爱服务] ⏭️ 忽略（非歌曲指令）:', rec.query)
      }
    }

    if (newestTime > latestRecordTime) {
      latestRecordTime = newestTime
      settingActions.updateSetting({ 'common.xiaomusic_last_time': newestTime })
    }
  } catch (err: any) {
    // 静默处理大部分错误，避免频繁弹窗
    log.warn('[小爱服务] 轮询异常:', err?.message ?? err)
  }
}

/**
 * 启动后台轮询服务。
 */
export function startPolling(): void {
  if (pollingTimer !== null) {
    log.info('[小爱服务] 轮询已在运行')
    return
  }

  const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
  const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

  if (!cookie || !did) {
    toast('请先在「设置」中配置小米 Cookie 和音箱设备 ID')
    return
  }

  // 从持久化设置恢复上次处理过的最新时间
  latestRecordTime = (settingState.setting['common.xiaomusic_last_time'] as number) || 0
  // 首次启动（默认值 0）：直接设为当前时间，跳过所有历史旧记录
  if (latestRecordTime === 0) {
    latestRecordTime = Date.now()
  }

  isPolling = true
  const POLL_INTERVAL = 3000

  pollOnce()

  pollingTimer = BackgroundTimer.setInterval(() => {
    pollOnce()
  }, POLL_INTERVAL)

  log.info('[小爱服务] ✅ 已启动')
}

/**
 * 停止后台轮询服务。
 */
export function stopPolling(): void {
  if (pollingTimer !== null) {
    BackgroundTimer.clearInterval(pollingTimer)
    pollingTimer = null
  }
  isPolling = false
  log.info('[小爱服务] ⏹️ 已停止')
}

/**
 * 服务是否正在运行。
 */
export function isServiceRunning(): boolean {
  return isPolling
}
