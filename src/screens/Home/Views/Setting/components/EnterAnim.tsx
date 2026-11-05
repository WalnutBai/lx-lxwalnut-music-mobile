/**
 * 兼容入口：入场动画已抽到 `@/components/common/EnterAnim`（2026-11-04）。
 *
 * 设置页 / 我的 / 小爱协同都在用旧的相对路径，这里保留 re-export，
 * 新代码请直接从 `@/components/common/EnterAnim` 引。
 */
export {
  EnterAnimScope,
  EnterAnimProvider,
  EnterAnimPage,
  EnterBlock,
  useEnterAnimStyle,
} from '@/components/common/EnterAnim'
