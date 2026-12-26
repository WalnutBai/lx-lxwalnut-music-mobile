import { useEffect, useRef, useState } from 'react'
import WyQrLoginModal, { type WyQrLoginModalType } from './WyQrLoginModal'

export default () => {
  const modalRef = useRef<WyQrLoginModalType>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const handleShow = () => {
      if (!visible) {
        setVisible(true)
        requestAnimationFrame(() => modalRef.current?.show())
      } else modalRef.current?.show()
    }
    global.app_event.on('showWyQrLogin', handleShow)
    return () => global.app_event.off('showWyQrLogin', handleShow)
  }, [visible])
  return visible ? <WyQrLoginModal ref={modalRef} /> : null
}
