import { log } from '@/utils/log'
import playerState from '@/store/player/state'
/**
 * 音效/均衡器专属增强日志（配合「均衡器失效修复」需求）。
 *
 * 约束：
 *  - 仅复用现有 @/utils/log 三级日志（自带时间戳、error.log 写盘、release 存活），
 *    不新增/重复封装日志工具。
 *  - 不改动任何 UI、交互、业务逻辑，仅新增埋点。
 *  - 每行日志自动附加统一前缀 + 当前曲目 id（playerState）作为唯一标识，
 *    便于在大量日志中过滤、复现定位。
 *
 * 级别约定（需求"日志分级区分"）：
 *  - info : 生命周期/参数正常执行
 *  - warn : 可继续但需关注（会话未就绪、保活占位、降级路径）
 *  - error: 致命失败（实例创建失败、绑定失败、无有效播放流仍被调用等）
 */

const PREFIX = '[AudioFx-UI]'

/** 当前播放曲目 id，供日志唯一标识使用 */
const getMusicId = (): string => {
  try {
    const info = playerState.playMusicInfo?.musicInfo
    return info && info.id ? String(info.id) : 'none'
  } catch {
    return 'none'
  }
}

const wrap = (...msgs: any[]): any[] => [
  PREFIX,
  `[music=${getMusicId()}]`,
  ...msgs,
]

/** 正常信息：生命周期触发、参数下发、判定通过 */
export const logInfo = (...msgs: any[]): void => {
  log.info(...wrap(...msgs))
}

/** 警告：可继续但需关注（保活占位、会话未就绪、降级路径） */
export const logWarn = (...msgs: any[]): void => {
  log.warn(...wrap(...msgs))
}

/** 致命：实例创建失败、会话不匹配、绑定失效 */
export const logError = (...msgs: any[]): void => {
  log.error(...wrap(...msgs))
}

/** 有效播放流判定所需的播放器会话 id */
export interface ValidityResult {
  /** 播放器当前真实音频会话 id；<=0 表示无有效播放输出流 */
  playerSessionId: number
  /** 最终判定结论 */
  conclusion: string
}

/**
 * 关键有效性校验（需求第四节）：每次配置音效后调用，输出判定结论。
 * 判定依据 JS 侧可获知的两个事实：
 *  1. 播放器是否存在有效音频输出流（playerSessionId > 0）；
 *  2. JS 本次期望绑定的会话 id（bindSid）是否与播放器会话一致。
 * 「实例创建是否成功」由原生侧负责输出（原生模块在创建失败分支已打 Log.e）。
 */
export const logValidity = async (bindSid: number, playerSessionId: number): Promise<ValidityResult> => {
  // ⚠️ 不在此处动态 import('@/utils/equalizer') 获取 playerSessionId：
  // 那样会与「equalizer.ts 静态 import audioFxLog」形成 equalizer ↔ audioFxLog 循环依赖，
  // 在开启 inlineRequires 的 release 构建下会间歇性让 equalizer/audioFx 模块解析为 undefined，
  // 导致 player/index.ts 调用 applySavedAudioFx 时崩出「Cannot read property 'applySavedAudioFx' of undefined」、进而 Init Failed。
  // 调用方（audioFx.ts / equalizer.ts）在调用前已通过 getPlayerSessionId() 拿到 sid，直接传参即可。
  const playerSid = playerSessionId ?? 0

  let conclusion: string
  if (playerSid <= 0) {
    conclusion = '【无效-全局0会话不匹配播放流】播放器当前无有效音频输出流'
  } else if (bindSid > 0 && bindSid !== playerSid) {
    conclusion = `【无效-会话不匹配播放流】本次绑定会话=${bindSid}，播放器会话=${playerSid}`
  } else {
    conclusion = `【生效】已绑定播放器会话 ${playerSid}，与播放流一致`
  }
  logInfo('[校验]', conclusion)
  return { playerSessionId: playerSid, conclusion }
}
