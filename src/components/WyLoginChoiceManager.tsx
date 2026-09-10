import { useEffect, useRef, useState } from 'react'
import WyLoginChoiceModal, { type WyLoginChoiceModalType } from './WyLoginChoiceModal'

export default () => {
  const modalRef = useRef<WyLoginChoiceModalType>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const handleShow = () => {
      if (!visible) {
        setVisible(true)
        requestAnimationFrame(() => modalRef.current?.show())
      } else modalRef.current?.show()
    }
    global.app_event.on('showWyLoginChoice', handleShow)
    return () => global.app_event.off('showWyLoginChoice', handleShow)
  }, [visible])
  return visible ? <WyLoginChoiceModal ref={modalRef} /> : null
}
