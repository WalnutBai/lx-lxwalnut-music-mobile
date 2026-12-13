import { useMemo } from 'react'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import Card from '../components/Card'

interface Props {
  label: string
  en: string
  options: readonly { id: string; label: string }[]
  activeId: string
  onSelect: (id: string) => void
}

export default ({ label, en, options, activeId, onSelect }: Props) => {
  const segOptions = useMemo(() => options.map((o) => ({ id: o.id, label: o.label })), [options])

  return (
    <Card label={label} en={en} active>
      <AkSeg options={segOptions} activeId={activeId} onSelect={onSelect} />
    </Card>
  )
}
