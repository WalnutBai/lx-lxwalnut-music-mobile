import { memo } from 'react'
import { useI18n } from '@/lang/i18n'

import Section from '../../components/Section'
import Equalizer from '../Equalizer'
import AudioFx from '../AudioFx'

// 合并面板：把「均衡器」与「音效（不含高音）」两个独立子模块平铺进
// 单个「音频设置」面板。两个子组件逻辑完全复用，仅各自隐藏标题与独立容器，
// 由外层 Section 统一提供「音频设置」标题与折叠，避免嵌套的多余卡片容器。
export default memo(() => {
  const t = useI18n()
  return (
    <Section title={t('setting_sound')} sectionId="setting_sound">
      <Equalizer showTitle={false} />
      <AudioFx showTitle={false} />
    </Section>
  )
})
