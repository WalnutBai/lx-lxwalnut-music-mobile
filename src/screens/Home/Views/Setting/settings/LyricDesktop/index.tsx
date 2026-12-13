import { memo } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import IsShowLyric from './IsShowLyric'
import IsLockLyric from './IsLockLyric'
import IsSingleLine from './IsSingleLine'
import IsShowToggleAnima from './IsShowToggleAnima'
import TextPositionX from './TextPositionX'
import TextPositionY from './TextPositionY'
import TextSize from './TextSize'
import ViewWidth from './ViewWidth'
import MaxLineNum from './MaxLineNum'
import TextOpacity from './TextOpacity'
import Theme from './Theme'
import LyricPreview from './LyricPreview'

export default memo(() => {
  const t = useI18n()

  return (
    <View>
      <EnterBlock>
        <LyricPreview />
      </EnterBlock>

      <EnterBlock>
        <Section
          title={t('setting_lyric_desktop_theme')}
          titleEn="theme"
          index="01"
          count={1}
          sectionId="lyric_theme"
        >
          <Theme last />
        </Section>
      </EnterBlock>

      <EnterBlock>
        <Section
          title={t('setting_lyric_desktop_group_display')}
          titleEn="display"
          index="02"
          count={4}
          sectionId="lyric_display"
        >
          <IsShowLyric />
          <IsLockLyric />
          <IsSingleLine />
          <IsShowToggleAnima last />
        </Section>
      </EnterBlock>

      <EnterBlock>
        <Section
          title={t('setting_lyric_desktop_group_align')}
          titleEn="align"
          index="03"
          count={2}
          sectionId="lyric_align"
        >
          <TextPositionX />
          <TextPositionY last />
        </Section>
      </EnterBlock>

      <EnterBlock>
        <Section
          title={t('setting_lyric_desktop_group_metrics')}
          titleEn="metrics"
          index="04"
          count={4}
          sectionId="lyric_metrics"
        >
          <TextSize />
          <ViewWidth />
          <MaxLineNum />
          <TextOpacity last />
        </Section>
      </EnterBlock>
    </View>
  )
})
