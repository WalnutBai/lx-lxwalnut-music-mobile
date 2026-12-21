import { memo } from 'react'

import HomeSection from '../Home'
import SearchSection from '../Search'
import ListSection from '../List'

export default memo(() => (
  <>
    <HomeSection />
    <SearchSection />
    <ListSection />
  </>
))
