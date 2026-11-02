const artistDataCache = new Map<string, any>()
const artistDetailCache = new Map<string, any>()
let dailyRecSongsCache: LX.Music.MusicInfoOnline[] | null = null
let dailyRecPlaylistsCache: any[] | null = null

export const getArtistCache = (key: string) => {
  return artistDataCache.get(key);
};

export const setArtistCache = (key: string, data: any) => {
  artistDataCache.set(key, data);
};

export const getArtistDetailCache = (artistId: string) => {
  return artistDetailCache.get(artistId);
};

export const setArtistDetailCache = (artistId: string, data: any) => {
  artistDetailCache.set(artistId, data);
};


export const clearArtistCache = (artistId: string) => {
  const songKeyPrefix = `${artistId}_songs_`;
  const albumKeyPrefix = `${artistId}_albums_`;
  for (const key of artistDataCache.keys()) {
    if (key.startsWith(songKeyPrefix) || key.startsWith(albumKeyPrefix)) {
      artistDataCache.delete(key);
    }
  }
  artistDetailCache.delete(artistId);
};

export const getDailyRecSongsCache = (): LX.Music.MusicInfoOnline[] | null => {
  return dailyRecSongsCache;
};

export const setDailyRecSongsCache = (data: LX.Music.MusicInfoOnline[]) => {
  dailyRecSongsCache = data;
};

export const clearDailyRecSongsCache = () => {
  dailyRecSongsCache = null;
};

export const getDailyRecPlaylistsCache = (): any[] | null => {
  return dailyRecPlaylistsCache;
};

export const setDailyRecPlaylistsCache = (data: any[]) => {
  dailyRecPlaylistsCache = data;
};

export const clearDailyRecPlaylistsCache = () => {
  dailyRecPlaylistsCache = null;
};
