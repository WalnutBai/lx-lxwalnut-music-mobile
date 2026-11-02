import ChoosePath, { type ReadOptions, type ChoosePathType } from '@/components/common/ChoosePath'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'

export interface FileSelectType {
  show: (options: ReadOptions, onSelect: typeof noop) => void
}
const noop = (path: string) => {}
export default forwardRef<FileSelectType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const [onSelect, setOnSelect] = useState<typeof noop>(noop)

  useImperativeHandle(ref, () => ({
    show(options, onSelect) {
      setOnSelect(() => onSelect ?? noop)
      if (visible) {
        requestAnimationFrame(() => {
          choosePathRef.current?.show(options)
        })
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          choosePathRef.current?.show(options)
        })
      }
    },
  }))

  return visible ? <ChoosePath ref={choosePathRef} onConfirm={onSelect} /> : null
})
