import { useEffect, useRef } from 'react'
import ArtistSelectorModal, {
  type ArtistSelectorModalType,
  type Artist,
} from './ArtistSelectorModal'

export default () => {
  const modalRef = useRef<ArtistSelectorModalType>(null)

  useEffect(() => {
    const handleShow = (artists: Artist[], onSelect: (artist: Artist) => void) => {
      modalRef.current?.show(artists, onSelect)
    }

    // @ts-expect-error
    global.app_event.on('showArtistSelector', handleShow)
    return () => {
      // @ts-expect-error
      global.app_event.off('showArtistSelector', handleShow)
    }
  }, [])

  return <ArtistSelectorModal ref={modalRef} />
}
