import { memo, useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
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
import ClassicSubTitle from '../../components/ClassicSubTitle'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import MaxCache from './MaxCache'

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
  const { ak, s } = useAk()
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

  const renderRow = (
    label: string,
    value: string,
    cleaning: boolean,
    disabled: boolean,
    onClear: () => void
  ) => (
    <View
      key={label}
      style={{
        minHeight: s(40),
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(16),
        paddingRight: s(12),
        paddingVertical: s(5),
      }}
    >
      <Text size={14} color={ak.fg} numberOfLines={1} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text size={14} color={ak.fg} numberOfLines={1} style={{ width: s(104), textAlign: 'right', paddingRight: s(12) }}>
        {value}
      </Text>
      <View style={{ width: s(72), alignItems: 'flex-end' }}>
        <AkButton size="sm" disabled={cleaning || disabled} onPress={onClear}>
          {cleaning ? '清除中' : '清除'}
        </AkButton>
      </View>
    </View>
  )

  return (
    <ClassicSubTitle title={t('setting__other_cache_manage')}>
      <View>
        {renderRow(
          t('setting__other_resource_cache_clear'),
          cacheInfo?.resourceSize ?? loadingText,
          resourceCleaning,
          !cacheInfo,
          () => {
            void clearResources()
          }
        )}
        {renderRow(
          t('setting__other_other_source_cache_clear'),
          cacheInfo ? `${cacheInfo.otherSourceKeys.length} 项` : loadingText,
          otherSourceCleaning,
          !cacheInfo?.otherSourceKeys.length,
          () => {
            void clearOtherSourceCache()
          }
        )}
        {renderRow(
          t('setting__other_lyric_cache_clear'),
          cacheInfo ? `${cacheInfo.lyricKeys.length} 项` : loadingText,
          lyricCleaning,
          !cacheInfo?.lyricKeys.length,
          () => {
            void clearLyricCache()
          }
        )}
        <MaxCache />
      </View>
    </ClassicSubTitle>
  )
})
