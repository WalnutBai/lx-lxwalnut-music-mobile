import { useEffect, useRef, useState } from 'react'
import XiaomiWebLoginModal, { type XiaomiWebLoginModalType } from './XiaomiWebLoginModal'

export default () => {
  const modalRef = useRef<XiaomiWebLoginModalType>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const handleShow = () => {
      if (modalRef.current) {
        modalRef.current.show()
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          modalRef.current?.show()
        })
      }
    }
    global.app_event.on('showXiaomiWebLogin', handleShow)

    return () => {
      global.app_event.off('showXiaomiWebLogin', handleShow)
    }
  }, [])

  return visible ? <XiaomiWebLoginModal ref={modalRef} /> : null
}
