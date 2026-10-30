import { useEffect, useState } from 'react'
import state from './state'

/**
 * 在线收藏索引（**跨页共享**，2026-10-30 为「我的」域补的读取口）。
 *
 * 结论先说：**不需要新建 store**。三平台的「已收藏 songId 集合」早就存在，只是没有对外暴露集合读口：
 *   - 状态：`store/user/state.ts:57/62/65`（`wy_/tx_/kg_liked_song_ids: Set<string>`）
 *   - 增删：`store/user/action.ts:15-23`（wy）、`:123-130`（tx）、`:178-185`（kg），都带等值早退、
 *     并各自广播 `wyLikedListChanged` / `txLikedListChanged` / `kgLikedListChanged`（`:11/17/23` 一带）
 *   - 原有订阅口只有「按单曲 id」的 `useIsWyLiked` / `useIsTxLiked` / `useIsKgLiked`（`:8/27/233`）
 *
 * 缺的只是「按平台订阅整个集合 / 计数」——下游「取消收藏卡片数字当场减一」要的是这个。
 * 所以补下面两个 hook，**不新增任何 store、不落盘**（集合本来就是登录后从接口重建的）。
 *
 * ⚠️ 只有 wy / tx / kg 三家有这个集合；kw / mg 没有收藏云歌单的对应关系。
 * 卡片数字在 kw/mg 上必须隐藏或显示为「—」，别补一个假 0。
 */
export type LikedPlatform = 'wy' | 'tx' | 'kg'

const likedIdSetGetters: Record<LikedPlatform, () => Set<string>> = {
  wy: () => state.wy_liked_song_ids,
  tx: () => state.tx_liked_song_ids,
  kg: () => state.kg_liked_song_ids,
}

const likedListChangedEvents: Record<
  LikedPlatform,
  'wyLikedListChanged' | 'txLikedListChanged' | 'kgLikedListChanged'
> = {
  wy: 'wyLikedListChanged',
  tx: 'txLikedListChanged',
  kg: 'kgLikedListChanged',
}

/**
 * 订阅某平台的「已收藏 songId 集合」。
 * 每次事件返回**新的 Set 实例**（原集合是原地 `add`/`delete` 的，不能直接拿去当依赖）。
 */
export const useLikedSongIds = (platform: LikedPlatform): Set<string> => {
  const [ids, setIds] = useState(() => new Set(likedIdSetGetters[platform]()))

  useEffect(() => {
    const handleUpdate = () => {
      setIds(new Set(likedIdSetGetters[platform]()))
    }
    global.state_event.on(likedListChangedEvents[platform], handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off(likedListChangedEvents[platform], handleUpdate)
    }
  }, [platform])

  return ids
}

/** 订阅某平台已收藏总数（卡片上的数字直接用这个）。 */
export const useLikedCount = (platform: LikedPlatform): number => {
  return useLikedSongIds(platform).size
}

export const useWyUid = () => {
  return state.wy_uid;
}

export const useIsWyLiked = (songId: string | number) => {
  const strId = String(songId)
  const [isLiked, setIsLiked] = useState(() => state.wy_liked_song_ids.has(strId))

  useEffect(() => {
    const handleUpdate = () => {
      const newLikedStatus = state.wy_liked_song_ids.has(strId)
      setIsLiked(currentStatus => currentStatus === newLikedStatus ? currentStatus : newLikedStatus)
    }
    global.state_event.on('wyLikedListChanged', handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off('wyLikedListChanged', handleUpdate)
    }
  }, [strId])

  return isLiked
}

export const useIsTxLiked = (songMid: string | number) => {
  const strId = String(songMid)
  const [isLiked, setIsLiked] = useState(() => state.tx_liked_song_ids.has(strId))

  useEffect(() => {
    const handleUpdate = () => {
      const newLikedStatus = state.tx_liked_song_ids.has(strId)
      setIsLiked(currentStatus => currentStatus === newLikedStatus ? currentStatus : newLikedStatus)
    }
    global.state_event.on('txLikedListChanged', handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off('txLikedListChanged', handleUpdate)
    }
  }, [strId])

  return isLiked
}

export const useIsWyArtistFollowed = (artistId: string | number | undefined) => {
  const strId = String(artistId)
  const [isFollowed, setIsFollowed] = useState(() => artistId === undefined || artistId === null ? false : state.wy_followed_artists.some(a => String(a.id) === strId))

  useEffect(() => {
    if (artistId === undefined || artistId === null) {
      setIsFollowed(false)
      return
    }

    const handleUpdate = () => {
      const newFollowedStatus = state.wy_followed_artists.some(a => String(a.id) === strId)
      setIsFollowed(newFollowedStatus)
    }

    global.state_event.on('wyFollowedListChanged', handleUpdate)
    handleUpdate()

    return () => {
      global.state_event.off('wyFollowedListChanged', handleUpdate)
    }
  }, [strId, artistId])

  return isFollowed
}

export const useWyFollowedArtists = () => {
  const [list, setList] = useState(() => state.wy_followed_artists)

  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.wy_followed_artists])
    }
    global.state_event.on('wyFollowedListChanged', handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off('wyFollowedListChanged', handleUpdate)
    }
  }, [])

  return list
}


export const useIsWyAlbumSubscribed = (albumId: string | number | undefined) => {
  const strId = String(albumId);
  const [isSubscribed, setIsSubscribed] = useState(() =>
    albumId === undefined || albumId === null ? false : state.wy_subscribed_albums.some(a => String(a.id) === strId),
  );

  useEffect(() => {
    if (albumId === undefined || albumId === null) {
      setIsSubscribed(false);
      return;
    }

    const handleUpdate = () => {
      const newSubscribedStatus = state.wy_subscribed_albums.some(a => String(a.id) === strId);
      setIsSubscribed(newSubscribedStatus);
    };

    global.state_event.on('wySubscribedAlbumsChanged', handleUpdate);
    handleUpdate();

    return () => {
      global.state_event.off('wySubscribedAlbumsChanged', handleUpdate);
    };
  }, [strId, albumId]);

  return isSubscribed;
};

export const useWySubscribedAlbums = () => {
  const [list, setList] = useState(() => state.wy_subscribed_albums);
  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.wy_subscribed_albums]);
    };
    global.state_event.on('wySubscribedAlbumsChanged', handleUpdate);
    handleUpdate();
    return () => {
      global.state_event.off('wySubscribedAlbumsChanged', handleUpdate);
    };
  }, []);
  return list;
};

export const useIsWyPlaylistSubscribed = (playlistId: string | number | undefined) => {
  const strId = String(playlistId);
  const [isSubscribed, setIsSubscribed] = useState(() =>
    playlistId === undefined || playlistId === null ? false : state.wy_subscribed_playlists.some(p => String(p.id) === strId),
  );

  useEffect(() => {
    if (playlistId === undefined || playlistId === null) {
      setIsSubscribed(false);
      return;
    }
    const handleUpdate = () => {
      const newSubscribedStatus = state.wy_subscribed_playlists.some(p => String(p.id) === strId);
      setIsSubscribed(newSubscribedStatus);
    };
    global.state_event.on('wySubscribedPlaylistsChanged', handleUpdate);
    handleUpdate();
    return () => {
      global.state_event.off('wySubscribedPlaylistsChanged', handleUpdate);
    };
  }, [strId, playlistId]);

  return isSubscribed;
};

export const useWySubscribedPlaylists = () => {
  const [list, setList] = useState(() => state.wy_subscribed_playlists);
  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.wy_subscribed_playlists]);
    };
    global.state_event.on('wySubscribedPlaylistsChanged', handleUpdate);
    handleUpdate();
    return () => {
      global.state_event.off('wySubscribedPlaylistsChanged', handleUpdate);
    };
  }, []);
  return list;
};

export const useTxSubscribedPlaylists = () => {
  const [list, setList] = useState(() => state.tx_subscribed_playlists);
  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.tx_subscribed_playlists]);
    };
    global.state_event.on('txSubscribedPlaylistsChanged', handleUpdate);
    handleUpdate();
    return () => {
      global.state_event.off('txSubscribedPlaylistsChanged', handleUpdate);
    };
  }, []);
  return list;
};

export const useIsTxAlbumSubscribed = (albumId: string | number | undefined) => {
  const strId = String(albumId)
  const [isSubscribed, setIsSubscribed] = useState(() =>
    albumId === undefined || albumId === null ? false : state.tx_subscribed_albums.some(a => String(a.id) === strId),
  )

  useEffect(() => {
    if (albumId === undefined || albumId === null) {
      setIsSubscribed(false)
      return
    }

    const handleUpdate = () => {
      const newSubscribedStatus = state.tx_subscribed_albums.some(a => String(a.id) === strId)
      setIsSubscribed(newSubscribedStatus)
    }

    global.state_event.on('txSubscribedAlbumsChanged', handleUpdate)
    handleUpdate()

    return () => {
      global.state_event.off('txSubscribedAlbumsChanged', handleUpdate)
    }
  }, [strId, albumId])

  return isSubscribed
}

export const useTxSubscribedAlbums = () => {
  const [list, setList] = useState(() => state.tx_subscribed_albums)
  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.tx_subscribed_albums])
    }
    global.state_event.on('txSubscribedAlbumsChanged', handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off('txSubscribedAlbumsChanged', handleUpdate)
    }
  }, [])
  return list
}

export const useIsKgLiked = (songId: string | number) => {
  const strId = String(songId)
  const [isLiked, setIsLiked] = useState(() => state.kg_liked_song_ids.has(strId))

  useEffect(() => {
    const handleUpdate = () => {
      const newLikedStatus = state.kg_liked_song_ids.has(strId)
      setIsLiked(currentStatus => currentStatus === newLikedStatus ? currentStatus : newLikedStatus)
    }
    global.state_event.on('kgLikedListChanged', handleUpdate)
    handleUpdate()
    return () => {
      global.state_event.off('kgLikedListChanged', handleUpdate)
    }
  }, [strId])

  return isLiked
}

export const useKgSubscribedPlaylists = () => {
  const [list, setList] = useState(() => state.kg_subscribed_playlists);
  useEffect(() => {
    const handleUpdate = () => {
      setList([...state.kg_subscribed_playlists]);
    };
    global.state_event.on('kgSubscribedPlaylistsChanged', handleUpdate);
    handleUpdate();
    return () => {
      global.state_event.off('kgSubscribedPlaylistsChanged', handleUpdate);
    };
  }, []);
  return list;
};
