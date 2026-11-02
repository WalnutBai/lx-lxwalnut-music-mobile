import { memo } from 'react'

import Section from '../../components/Section'
import IsShowLyric from './IsShowLyric'
import IsLockLyric from './IsLockLyric'
import IsShowToggleAnima from './IsShowToggleAnima'
import IsSingleLine from './IsSingleLine'
import TextSize from './TextSize'
import ViewWidth from './ViewWidth'
import MaxLineNum from './MaxLineNum'
import TextOpacity from './TextOpacity'
import TextPositionX from './TextPositionX'
import TextPositionY from './TextPositionY'
import { useI18n } from '@/lang'
import Theme from './Theme'

/**
 * 桌面歌词设置。
 *
 * `embedded`：设置首页把它当**独立分组**用（分组卡已经给了标题，这里不要再套一层 Section 标题）；
 * 不传时保持原来的「自带 Section 标题」形态。
 */
export default memo(({ embedded = false }: { embedded?: boolean }) => {
  const t = useI18n()

  const content = (
    <>
      <IsShowLyric />
      <IsLockLyric />
      <IsSingleLine />
      <IsShowToggleAnima />
      {/* 两个对齐方式挪到「显示歌词切换动画」下方（2026-11-02 用户要求） */}
      <TextPositionX />
      <TextPositionY />
      <Theme />
      <TextSize />
      <ViewWidth />
      <MaxLineNum />
      <TextOpacity />
    </>
  )

  if (embedded) return content

  return (
    <Section title={t('setting_lyric_desktop')} sectionId="setting_lyricDesktop">
      {content}
    </Section>
  )
})
