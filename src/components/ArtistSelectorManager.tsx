import { useEffect } from 'react'
import { showArtistSelectorOverlay } from '@/navigation/utils'
import type { Artist } from '@/navigation/components/ArtistSelectorOverlay'

export default () => {
  useEffect(() => {
    const handleShow = (artists: Artist[], onSelect: (artist: Artist) => void) => {
      showArtistSelectorOverlay(artists, onSelect)
    }

    global.app_event.on('showArtistSelector', handleShow)
    return () => {
      global.app_event.off('showArtistSelector', handleShow)
    }
  }, [])

  return null
}
