import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import IsEnablePersonalDaily from './IsEnablePersonalDaily'

export const HomeContent = memo(() => (
  <>
    <IsEnablePersonalDaily last />
  </>
))

export default memo(() => {
  return (
    <EnterBlock>
      <Section title="首页" titleEn="HOME" index="01" count={1} sectionId="setting_home">
        <HomeContent />
      </Section>
    </EnterBlock>
  )
})
