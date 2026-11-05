import { memo } from 'react'
import { View } from 'react-native'
import { Navigation } from 'react-native-navigation'

import PluginManage from '@/screens/Home/Views/PluginManage'
import ThemePage from '@/screens/Home/Views/Theme'
import DownloadPage from '@/screens/Home/Views/Download'

/**
 * 工具页的**独立 screen 壳**（RNN push）。
 *
 * 为什么要有它（2026-11-03）：
 * 之前工具页是首页 pager 里的一页，和实体页平级横排 —— 于是
 * 侧滑返回没有"上一级"、返回时抽屉状态被切页带关、转场也只能是 pager 的单向位移。
 * 参考项目（MusicFree）用的是导航栈（Drawer + Stack），二级页 push 上去、pop 回来，
 * 这三个问题天然不存在。我们没有 React Navigation，就用同样的方式：RNN push 一个 screen。
 *
 * 现在只接了「插件管理」，验证通过后把主题 / 下载 / 小爱 / 设置一起挪过来。
 */
export type ToolPageKey = 'plugin' | 'theme' | 'download'

export default memo(({ page, componentId }: { page: ToolPageKey; componentId: string }) => {
  // screen 内的返回 = pop（栈自己处理动画与侧滑）
  const back = () => {
    void Navigation.pop(componentId)
  }

  if (page === 'plugin') return <PluginManage onBack={back} />
  if (page === 'theme') return <ThemePage onBack={back} />
  if (page === 'download') return <DownloadPage onBack={back} />
  return <View />
})
