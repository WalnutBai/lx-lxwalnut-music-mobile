import { NativeModules } from 'react-native'

const { MusicWidgetModule } = NativeModules

/**
 * Update the home screen widgets (4x1 & 4x2) with current playback info
 */
export const updateWidget = async (
  title: string,
  artist: string,
  album: string,
  isPlaying: boolean,
  artworkUrl?: string,
  position?: number,
  duration?: number
): Promise<void> => {
  return MusicWidgetModule.updateWidget(
    title,
    artist,
    album,
    isPlaying,
    artworkUrl ?? '',
    position ?? 0,
    duration ?? 0
  )
}
