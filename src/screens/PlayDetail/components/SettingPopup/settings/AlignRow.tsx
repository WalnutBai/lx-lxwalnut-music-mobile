import { memo, useMemo } from 'react'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import Card from '../components/Card'

interface Props {
  label: string
  options: readonly { id: string; label: string }[]
  activeId: string
  onSelect: (id: string) => void
}

export default memo(({ label, options, activeId, onSelect }: Props) => {
  const segOptions = useMemo(() => options.map((o) => ({ id: o.id, label: o.label })), [options])
  return (
    <Card
      full
      label={label}
      right={<AkSeg size="sm" options={segOptions} activeId={activeId} onSelect={onSelect} />}
    />
  )
})
