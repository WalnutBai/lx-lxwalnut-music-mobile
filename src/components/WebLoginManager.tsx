import { useEffect, useRef, useState } from 'react';
import WebLoginModal, { type WebLoginModalType } from './WebLoginModal';

export default () => {
  const modalRef = useRef<WebLoginModalType>(null);
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);

  useEffect(() => {
    const handleShow = () => {
      if (visibleRef.current) {
        modalRef.current?.show();
      } else {
        visibleRef.current = true;
        setVisible(true);
        requestAnimationFrame(() => {
          modalRef.current?.show();
        });
      }
    };

    global.app_event.on('showWebLogin', handleShow);
    return () => {
      global.app_event.off('showWebLogin', handleShow);
    };
  }, []);

  return visible ? <WebLoginModal ref={modalRef} /> : null;
};
