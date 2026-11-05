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


export default memo(({ embedded = false }: { embedded?: boolean }) => {
  const t = useI18n()

  const content = (
    <>
      <IsShowLyric />
      <IsLockLyric />
      <IsSingleLine />
      <IsShowToggleAnima />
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
