import { initCarModeWatch } from '@/utils/landscape'

/**
 * 参考 v26.09.20：启动时自动识别系统车机 UiMode / 投屏环境。
 * 新版把车机模式改成了手动设置项，这里把识别结果接回设置体系，
 * 并注册动态监听，实现「连投屏自动进车机模式、断开自动恢复」。
 */
export default async () => {
  await initCarModeWatch()
}
