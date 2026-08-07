/**
 * 音质档位 → 在线通用音质标签（Badge）的统一映射
 *
 * 所有展示"音质"的地方（在线列表 / 本地列表 / 播放详情 / 播放历史日历 / 曲库分析）
 * 必须共用这一套「档位 → Badge 类型 + i18n 文案 + 颜色」逻辑，禁止各自维护独立文案/配色。
 * - 类型与文案：与在线列表 useQualityTag / 播放详情 HeaderNew QUALITY_BADGES 完全一致
 *   （flac→SQ、320k→HQ、master→Master、hires→24bit、atmos→Atmos、atmos_plus→Atmos2.0）
 * - 颜色权威来源：@/components/common/Badge 内置 type 色表（QUALITY_COLORS 与其一一对应，
 *   供甜甜圈图等无法直接渲染 Badge 的场景取色）
 */
import type { BadgeType } from '@/components/common/Badge'

/** 档位 → Badge 类型（颜色由 Badge 组件统一决定） */
export const QUALITY_BADGE_TYPE: Record<string, BadgeType> = {
  master: 'master',
  atmos_plus: 'atmos_plus',
  atmos: 'atmos',
  hires: 'hires',
  flac: 'sq',
  '320k': 'hq',
  '192k': 'hq',
  '128k': 'hq',
}

/** 档位 → i18n 文案 key（与在线列表 useQualityTag 完全一致） */
export const QUALITY_BADGE_TEXT_KEY: Record<string, string> = {
  master: 'quality_lossless_master',
  atmos_plus: 'quality_lossless_atmos_plus',
  atmos: 'quality_lossless_atmos',
  hires: 'quality_lossless_24bit',
  flac: 'quality_lossless',
  '320k': 'quality_high_quality',
}

/** 低码率档位直接显示码率文本（与在线 192k → '192k' 同款写法） */
export const QUALITY_BADGE_RATE_TEXT: Record<string, string> = {
  '192k': '192k',
  '128k': '128k',
}

/** 档位 → 颜色（与 Badge 组件色表一一对应，供图表等非 Badge 渲染处使用） */
export const QUALITY_COLORS: Record<string, string> = {
  master: '#d32f2f', // Badge master 红
  atmos_plus: '#9c27b0', // Badge atmos_plus 紫
  atmos: '#ff9800', // Badge atmos 橙
  hires: '#e91e63', // Badge hires 粉
  flac: '#ffc107', // Badge sq 黄
  '320k': '#007aff', // Badge hq 蓝
  '192k': '#888888', // Badge grey 灰
  '128k': '#888888', // Badge grey 灰
}

/** 取音质标签显示文本：优先 i18n 文案，其次码率文本，最后原样返回档位 */
export const getQualityBadgeText = (quality: string, t: (key: string) => string): string => {
  const key = QUALITY_BADGE_TEXT_KEY[quality]
  if (key) return t(key)
  const rate = QUALITY_BADGE_RATE_TEXT[quality]
  if (rate) return rate
  return quality
}
