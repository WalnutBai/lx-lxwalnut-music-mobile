import { useEffect, useRef, useState } from 'react'
import QQPhoneLoginModal, { type QQPhoneLoginModalType } from './QQPhoneLoginModal'
export default () => {
  const modalRef = useRef<QQPhoneLoginModalType>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const show = () => {
      if (!visible) {
        setVisible(true)
        requestAnimationFrame(() => modalRef.current?.show())
      } else modalRef.current?.show()
    }
    global.app_event.on('showTxPhoneLogin', show)
    return () => global.app_event.off('showTxPhoneLogin', show)
  }, [visible])
  return visible ? <QQPhoneLoginModal ref={modalRef} /> : null
}
