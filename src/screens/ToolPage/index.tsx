import { memo } from 'react'
import { View } from 'react-native'
import { Navigation } from 'react-native-navigation'

import PluginManage from '@/screens/Home/Views/PluginManage'
import ThemePage from '@/screens/Home/Views/Theme'
import DownloadPage from '@/screens/Home/Views/Download'

export type ToolPageKey = 'plugin' | 'theme' | 'download'

export default memo(({ page, componentId }: { page: ToolPageKey; componentId: string }) => {
  
  const back = () => {
    void Navigation.pop(componentId)
  }

  if (page === 'plugin') return <PluginManage onBack={back} />
  if (page === 'theme') return <ThemePage onBack={back} />
  if (page === 'download') return <DownloadPage onBack={back} />
  return <View />
})
