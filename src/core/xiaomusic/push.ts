import { getMusicUrl } from '@/core/music'
import { getPreferredQuality, QUALITY_RANK } from '@/core/music/utils'
import { validateAudioUrl } from '@/core/music/urlValidator'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { updateSetting } from '@/core/common'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import {
  fetchCloudDevices,
  playUrlOnCloud,
  pauseCloud,
  getStatusCloud,
  setVolumeCloud,
  type CloudDevice,
} from '@/core/xiaomusic/xiaomiCloud'
import { rewriteForSpeaker } from '@/core/xiaomusic/localProxy'
import { recordExternalPlay } from '@/core/init/player/playStats'

/** 把音乐时长字段（"02:30" 或 "150" 或 150）解析为秒，无法解析返回 0。 */
function parseInterval(v: unknown): number {
  if (typeof v === 'number' && v > 0) return v
  if (typeof v !== 'string' || !v) return 0
  if (v.includes(':')) {
    const parts = v.split(':').map(Number)
    if (parts.some(isNaN)) return 0
    return parts.reduce((acc, n) => acc * 60 + n, 0)
  }
  const n = Number(v)
  return isNaN(n) ? 0 : n
}

function getDid(): string {
  return (settingState.setting['common.xiaomusic_did'] || '').trim()
}

function ensureConfig(): { did: string } | null {
  const did = getDid()
  if (!did) {
    // 未配置设备 ID：静默处理，不弹「未配置小爱协同设备 ID…」提醒。
    // 该函数会被进入界面时的自动查询（fetchXiaomiPlayerStatus 等）多次调用，
    // 未配置状态下弹 toast 会连续骚扰不想用此功能的用户。
    return null
  }
  return { did }
}

export interface XiaomiDevice {
  did: string
  name: string
}

export const fetchXiaomiDevices = async (): Promise<XiaomiDevice[]> => {
  const devices: CloudDevice[] = await fetchCloudDevices()
  return devices.map((d) => ({ did: d.did, name: d.name }))
}

/**
 * 把一首歌推送到小爱音箱播放：
 * 1) 取用户偏好音质
 * 2) 获取音频直链（isRefresh=true 跳过缓存）
 * 3) HEAD 探活 + 文件大小比对验证实际音质
 * 4) 若不匹配，按 QUALITY_RANK 降级到实际相符的音质
 * 5) 推送到小米云
 */
export const pushMusicToXiaomiSpeaker = async (musicInfo: LX.Music.MusicInfo | LX.Music.MusicInfoOnline): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const { did } = cfg
  const source = (musicInfo as any).source || '?'

  const qualitySizes = ((musicInfo as any).meta?._qualitys || {}) as Record<string, { size: string | null }>
  const preferredQuality = (getPreferredQuality(source as LX.OnlineSource) || '128k') as LX.Quality

  let qualitiesToTry: LX.Quality[]
  const availableQualities = Object.keys(qualitySizes) as LX.Quality[]
  if (availableQualities.length === 0) {
    // _qualitys 为空（如 txUserApi 获取的歌缺少音质元数据），直接尝试所有标准音质
    const prefIdx = QUALITY_RANK.indexOf(preferredQuality)
    qualitiesToTry = prefIdx >= 0
      ? QUALITY_RANK.slice(prefIdx)
      : ['flac', '320k', '128k'] as LX.Quality[]
  } else {
    // 跟 playerErrorHandler.ts tryLowerQuality 一样的音质降级逻辑
    const sortedQualities = availableQualities
      .filter((q) => QUALITY_RANK.includes(q))
      .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))
    const preferredIndex = QUALITY_RANK.indexOf(preferredQuality)
    qualitiesToTry = sortedQualities.filter((q) => {
      const idx = QUALITY_RANK.indexOf(q)
      return preferredIndex >= 0 ? idx >= preferredIndex : true
    })
  }

  // 推送场景禁止写入缓存，临时关掉
  const origCacheSetting = settingState.setting['player.enableCacheValidation']
  settingState.setting['player.enableCacheValidation'] = false
  try {
    let audioUrl = ''
    let usedQuality = ''
    for (const quality of qualitiesToTry) {
      try {
        const url = await getMusicUrl({ musicInfo, quality, isRefresh: true, allowToggleSource: false })
        if (!url) continue

        const { valid, actualQuality } = await validateAudioUrl(url, quality, qualitySizes, (msg) => log.info(`[推送验证] ${msg}`), { source })
        if (!valid) {
          log.warn(`[小爱推送] ⏭️ ${quality} 不可播，尝试降级`)
          continue
        }

        const effectiveQuality = (actualQuality && actualQuality !== quality) ? actualQuality : quality
        audioUrl = url
        usedQuality = effectiveQuality
        log.info(`[小爱推送] ✅ 获取音频: ${effectiveQuality}`)
        break
      } catch (err: any) {
        log.warn(`[小爱推送] ⏭️ ${quality} 获取失败: ${err?.message}`)
      }
    }
    if (!audioUrl) throw new Error(global.i18n.t('xiaomusic_no_quality'))
    // rewriteForSpeaker 内部会先解析网关/签名 302 为最终 CDN 直链，再定稿
    // （可能已转成手机本地代理），最后一次性下发给音箱，避免 playUrlOnCloud 二次改写。
    const finalUrl = await rewriteForSpeaker(audioUrl)
    await playUrlOnCloud(did, finalUrl, { skipRewrite: true })
    updateSetting({ 'common.xiaomusic_last_url': finalUrl })
    log.info(`[小爱推送] ✅ 推送到音箱: ${musicInfo.name} | 平台: ${source} | 音质: ${usedQuality} | URL: ${finalUrl}`)

    // 听歌统计：小爱协同只传 URL，启动即计 1 次，playTime 用歌曲时长估算
    await recordExternalPlay(
      musicInfo as LX.Music.MusicInfo,
      'xiaoai',
      parseInterval((musicInfo as any).interval)
    )
  } finally {
    settingState.setting['player.enableCacheValidation'] = origCacheSetting
  }
}

/** 暂停 / 停止当前播放。 */
export const stopXiaomiSpeaker = async (): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const { did } = cfg

  log.info('[小爱控制] 暂停 deviceId=', did)
  try {
    await pauseCloud(did)
    toast(global.i18n.t('xiaomusic_paused'))
  } catch (err: any) {
    log.error('[小爱控制] 暂停失败', err)
    toast(global.i18n.t('xiaomusic_op_fail') + (err?.message || String(err)))
  }
}

/**
 * 继续播放：重推上一次 URL。
 * OH2P 硬件上 player_play_operation {action:'play'} 行为等同于 stop，
 * 不支持从暂停位置恢复，故直接落地重推 URL（歌曲会从头播放）。
 */
export const resumeXiaomiSpeaker = async (): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const { did } = cfg
  const lastUrl = (settingState.setting['common.xiaomusic_last_url'] || '').trim()

  log.info('[小爱控制] resume deviceId=', did, ' lastUrl 存在=', !!lastUrl)

  if (!lastUrl) {
    toast(global.i18n.t('xiaomusic_no_resume'))
    return
  }

  try {
    // lastUrl 是上次推送时已定稿的最终 URL（可能已转代理、也可能是直链），不再二次改写
    await playUrlOnCloud(did, lastUrl, { skipRewrite: true })
    log.info('[小爱控制] ✅ 重推 URL 成功')
    toast(global.i18n.t('xiaomusic_resumed'))
  } catch (err: any) {
    log.error('[小爱控制] 重推 URL 失败:', err?.message)
    toast(global.i18n.t('xiaomusic_op_fail') + (err?.message || String(err)))
  }
}

export interface XiaomiPlayerStatus {
  status: number
  volume: number
  [k: string]: any
}

/** 获取小爱音箱播放状态（status: 1=播放，其它=停止/空闲）。 */
export const fetchXiaomiPlayerStatus = async (): Promise<XiaomiPlayerStatus | null> => {
  const cfg = ensureConfig()
  if (!cfg) return null
  log.info('[小爱控制] 获取播放状态 deviceId=', cfg.did)
  const s = await getStatusCloud(cfg.did)
  log.info('[小爱控制] 播放状态=', s ? `status=${s.status} volume=${s.volume}` : '(null，见日志)')
  return s
}

/** 设置小爱音箱音量（0-100）。 */
export const setXiaomiVolume = async (volume: number): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const v = Math.max(0, Math.min(100, Math.round(volume)))
  log.info('[小爱控制] 设置音量 deviceId=', cfg.did, ' volume=', v)
  try {
    await setVolumeCloud(cfg.did, v)
  } catch (err: any) {
    log.error('[小爱控制] 设置音量失败', err)
    toast(global.i18n.t('xiaomusic_volume_fail') + (err?.message || String(err)))
  }
}
