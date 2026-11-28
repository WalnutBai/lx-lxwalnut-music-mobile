import { useEffect, useRef, useState } from 'react'
import WyPhoneLoginModal, { type WyPhoneLoginModalType } from './WyPhoneLoginModal'

export default () => {
  const modalRef = useRef<WyPhoneLoginModalType>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const handleShow = () => {
      if (!visible) {
        setVisible(true)
        requestAnimationFrame(() => modalRef.current?.show())
      } else modalRef.current?.show()
    }
    global.app_event.on('showWyPhoneLogin', handleShow)
    return () => global.app_event.off('showWyPhoneLogin', handleShow)
  }, [visible])
  return visible ? <WyPhoneLoginModal ref={modalRef} /> : null
}
