import { memo } from 'react'

import type { FeatureCardBaseProps, FeatureCardTheme } from './shared'
import EditorialCard from './EditorialCard'
import AuroraCard from './AuroraCard'
import VinylCard from './VinylCard'

const THEMES: FeatureCardTheme[] = ['editorial', 'aurora', 'vinyl']

const shuffleThemes = (): FeatureCardTheme[] => {
  const order = [...THEMES]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

const assigned = shuffleThemes()

const PLATFORM_THEME: Record<'tx' | 'wy' | 'kg', FeatureCardTheme> = {
  tx: assigned[0],
  wy: assigned[1],
  kg: assigned[2],
}

const CARD_BY_THEME: Record<FeatureCardTheme, typeof EditorialCard> = {
  editorial: EditorialCard,
  aurora: AuroraCard,
  vinyl: VinylCard,
}

export interface FeatureCardSlotProps extends FeatureCardBaseProps {
  platform: string
}

export default memo(({ platform, ...props }: FeatureCardSlotProps) => {
  const theme = PLATFORM_THEME[platform as keyof typeof PLATFORM_THEME] ?? assigned[0]
  const Card = CARD_BY_THEME[theme]
  return <Card {...props} />
})
