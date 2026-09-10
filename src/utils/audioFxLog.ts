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

const wrap = (...msgs: any[]): any[] => [PREFIX, `[music=${getMusicId()}]`, ...msgs]

/** 致命错误：实例创建失败、会话不匹配、绑定失效 */
export const logError = (...msgs: any[]): void => {
  log.error(...wrap(...msgs))
}
