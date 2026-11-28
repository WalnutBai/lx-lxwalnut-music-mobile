// src/utils/musicSdk/wy/homeFeed.js
//
//

import { httpFetch } from '../../request'
import { log } from '@/utils/log'
import musicDetailApi from './musicDetail'
import extended from './extended'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const anonymousGet = async (path, params = {}) => {
  const searchParams = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  const url = `https://music.163.com${path}${searchParams ? `?${searchParams}` : ''}`
  const { body, statusCode } = await httpFetch(url, {
    method: 'get',
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://music.163.com/',
      origin: 'https://music.163.com',
    },
  }).promise
  if (statusCode !== 200) throw new Error(`获取失败（HTTP ${statusCode}）`)
  if (body?.code != null && body.code !== 200) {
    throw new Error(body?.message || `获取失败（code ${body.code}）`)
  }
  return body
}

const toHttps = (url) => (typeof url === 'string' ? url.replace(/^http:\/\//, 'https://') : '')

export default {
  async getNewSongs(limit = 8) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/personalized/newsong', { limit })
      const songs = (Array.isArray(body?.result) ? body.result : [])
        .map((item) => item?.song)
        .filter((song) => song && song.id)
      if (!songs.length) return { source: 'wy', list: [] }
      const privileges = songs.map((song) => song.privilege).filter(Boolean)
      const list = await musicDetailApi.filterList({
        songs,
        privileges: privileges.length ? privileges : undefined,
      })
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_newsong_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getTopArtists(limit = 24, offset = 0) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/artist/top', {
        limit,
        offset,
        total: true,
        type: 1,
      })
      const artists = Array.isArray(body?.artists) ? body.artists : []
      const list = artists
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || !name) return null
          return {
            source: 'wy',
            id,
            name,
            coverUrl: toHttps(item.picUrl || item.img1v1Url),
          }
        })
        .filter(Boolean)
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_artist_top_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getMvFirst(limit = 8) {
    const startedAt = Date.now()
    try {
      const body = await anonymousGet('/api/mv/first', { limit })
      const mvs = Array.isArray(body?.data) ? body.data : []
      const list = mvs
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || !name) return null
          return {
            source: 'wy',
            id,
            name,
            artist: item.artistName || '',
            coverUrl: toHttps(item.cover),
            playCount: Number(item.playCount) || 0,
            duration: Number(item.duration) || 0,
            webUrl: `https://music.163.com/mv?id=${id}`,
          }
        })
        .filter(Boolean)
      return { source: 'wy', list }
    } catch (error) {
      log.error(
        `SEARCH home_mv_first_load_failed source=wy stage=api_request limit=${limit} reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getNewAlbums(limit = 8, offset = 0) {
    const startedAt = Date.now()
    const mapAlbums = (albums) =>
      (Array.isArray(albums) ? albums : [])
        .map((item) => {
          const id = item?.id != null ? String(item.id) : ''
          const name = item?.name || ''
          if (!id || name === '0' || !name) return null
          return {
            source: 'wy',
            id,
            name,
            artist: item?.artist?.name || '',
            coverUrl: toHttps(item.picUrl || item.blurPicUrl),
            publishTime: Number(item.publishTime) || 0,
          }
        })
        .filter(Boolean)

    try {
      const body = await extended.getNewAlbums(limit, offset)
      const list = mapAlbums(body?.list)
      if (list.length) return { source: 'wy', list }
      throw new Error('empty albums')
    } catch (error) {
      try {
        const body = await anonymousGet('/api/discovery/newAlbum', { limit, offset })
        return { source: 'wy', list: mapAlbums(body?.albums) }
      } catch (fallbackError) {
        log.error(
          `SEARCH home_new_albums_load_failed source=wy stage=api_request limit=${limit} reason=${fallbackError?.message || fallbackError} first_reason=${error?.message || error} elapsed=${Date.now() - startedAt}ms`
        )
        throw fallbackError
      }
    }
  },
}
