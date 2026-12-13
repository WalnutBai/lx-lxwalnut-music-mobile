import { memo, useCallback, useEffect, useState } from 'react'
import {
  confirmDialog,
  resetIgnoringBatteryOptimizationCheck,
  resetNotificationPermissionCheck,
  toast,
} from '@/utils/tools'
import { getAppCacheSize, clearAppCache } from '@/utils/nativeModules/cache'
import { getCacheSize, clearCache } from '@/plugins/player/utils'
import { sizeFormate } from '@/utils'
import { clearLyric, clearMusicUrl, clearOtherSource, getMetaCache } from '@/utils/data'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import AkGridCell, { AkGrid } from '../../prts/AkGridCell'
import { useAk } from '../../prts/useAk'

type CacheInfo = {
  resourceSize: string
  otherSourceKeys: string[]
  lyricKeys: string[]
}

let cachedInfo: CacheInfo | null = null
let loadingInfo: Promise<CacheInfo> | null = null

const loadCacheInfo = () => {
  if (cachedInfo) return Promise.resolve(cachedInfo)
  if (loadingInfo) return loadingInfo
  loadingInfo = Promise.all([getAppCacheSize(), getCacheSize(), getMetaCache()])
    .then(([appSize, playerSize, meta]) => {
      cachedInfo = {
        resourceSize: sizeFormate(appSize + playerSize),
        otherSourceKeys: meta.otherSourceKeys,
        lyricKeys: meta.lyricKeys,
      }
      return cachedInfo
    })
    .finally(() => {
      loadingInfo = null
    })
  return loadingInfo
}

const reloadCacheInfo = () => {
  cachedInfo = null
  return loadCacheInfo()
}

export default memo(() => {
  const t = useI18n()
  const { ak } = useAk()
  const [resourceCleaning, setResourceCleaning] = useState(false)
  const [otherSourceCleaning, setOtherSourceCleaning] = useState(false)
  const [lyricCleaning, setLyricCleaning] = useState(false)
  const [cacheInfo, setCacheInfo] = useState<CacheInfo | null>(cachedInfo)

  const refresh = useCallback(() => {
    void loadCacheInfo().then((info) => setCacheInfo(info))
  }, [])

  useEffect(() => {
    if (!cachedInfo) refresh()
  }, [refresh])

  const clearResources = async () => {
    if (!cacheInfo) return
    const confirmed = await confirmDialog({
      message: t('confirm_tip'),
      confirmButtonText: t('list_remove_tip_button'),
    })
    if (!confirmed) return
    setResourceCleaning(true)
    try {
      await Promise.all([
        clearAppCache(),
        clearCache(),
        clearMusicUrl(),
        resetNotificationPermissionCheck(),
        resetIgnoringBatteryOptimizationCheck(),
      ])
    } finally {
      setResourceCleaning(false)
    }
    toast(t('setting_other_cache_clear_success_tip'))
    const info = await reloadCacheInfo()
    setCacheInfo(info)
  }

  const clearOtherSourceCache = async () => {
    if (!cacheInfo?.otherSourceKeys.length) return
    setOtherSourceCleaning(true)
    try {
      await clearOtherSource(cacheInfo.otherSourceKeys)
    } finally {
      setOtherSourceCleaning(false)
    }
    toast(t('setting_other_cache_clear_success_tip'))
    cachedInfo = { ...cacheInfo, otherSourceKeys: [] }
    setCacheInfo(cachedInfo)
  }

  const clearLyricCache = async () => {
    if (!cacheInfo?.lyricKeys.length) return
    setLyricCleaning(true)
    try {
      await clearLyric(cacheInfo.lyricKeys)
    } finally {
      setLyricCleaning(false)
    }
    toast(t('setting_other_cache_clear_success_tip'))
    setCacheInfo(cachedInfo)
  }

  const loadingText = t('setting_other_cache_getting')

  return (
    <>
      <AkGrid>
        <AkGridCell
          label={t('setting__other_resource_cache_clear')}
          labelEn="cache"
          danger
          disabled={!cacheInfo}
          onPress={clearResources}
          right={
            <Text
              size={10.5}
              color={ak.danger}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700' }}
            >
              {cacheInfo?.resourceSize ?? loadingText}
            </Text>
          }
        />
        <AkGridCell
          label={t('setting__other_other_source_cache_clear')}
          labelEn="source"
          danger
          disabled={!cacheInfo?.otherSourceKeys.length}
          onPress={clearOtherSourceCache}
          right={
            <Text
              size={10.5}
              color={ak.danger}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700' }}
            >
              {cacheInfo ? `${cacheInfo.otherSourceKeys.length} 项` : loadingText}
            </Text>
          }
        />
        <AkGridCell
          label={t('setting__other_lyric_cache_clear')}
          labelEn="lyric"
          danger
          disabled={!cacheInfo?.lyricKeys.length}
          onPress={clearLyricCache}
          right={
            <Text
              size={10.5}
              color={ak.danger}
              numberOfLines={1}
              style={{ fontFamily: 'monospace', fontWeight: '700' }}
            >
              {cacheInfo ? `${cacheInfo.lyricKeys.length} 项` : loadingText}
            </Text>
          }
        />
      </AkGrid>
    </>
  )
})
