import ChoosePath, { type ReadOptions, type ChoosePathType } from '@/components/common/ChoosePath'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'

export interface FileSelectType {
  show: (options: ReadOptions, onSelect: typeof noop) => void
}
const noop = (path: string) => {}
export default forwardRef<FileSelectType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  // 用 useState 存储回调，确保 ChoosePath 的 onConfirm 属性能正确更新
  const [onSelect, setOnSelect] = useState<typeof noop>(noop)

  useImperativeHandle(ref, () => ({
    show(options, onSelect) {
      setOnSelect(() => onSelect ?? noop)
      if (visible) {
        // visible 已为 true，需要等 setOnSelect 触发重新渲染后再调用 show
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
