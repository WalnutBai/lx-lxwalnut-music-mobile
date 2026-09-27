import { memo, useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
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

const CacheRow = memo(
  ({
    label,
    value,
    cleaning,
    disabled,
    onClear,
  }: {
    label: string
    value: string
    cleaning: boolean
    disabled: boolean
    onClear: () => void
  }) => (
    <View style={styles.row}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.value} numberOfLines={1}>
        {value}
      </Text>
      <View style={styles.buttonSlot}>
        <Button disabled={cleaning || disabled} onPress={onClear}>
          {cleaning ? '清除中' : '清除'}
        </Button>
      </View>
    </View>
  )
)

export default memo(() => {
  const t = useI18n()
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

  const clearResources = () => {
    if (!cacheInfo) return
    void confirmDialog({
      message: t('confirm_tip'),
      confirmButtonText: t('list_remove_tip_button'),
    }).then((confirmed) => {
      if (!confirmed) return
      setResourceCleaning(true)
      void Promise.all([
        clearAppCache(),
        clearCache(),
        clearMusicUrl(),
        resetNotificationPermissionCheck(),
        resetIgnoringBatteryOptimizationCheck(),
      ]).finally(() => {
        toast(t('setting_other_cache_clear_success_tip'))
        setResourceCleaning(false)
        void reloadCacheInfo().then((info) => setCacheInfo(info))
      })
    })
  }

  const clearOtherSourceCache = () => {
    if (!cacheInfo?.otherSourceKeys.length) return
    setOtherSourceCleaning(true)
    void clearOtherSource(cacheInfo.otherSourceKeys).finally(() => {
      toast(t('setting_other_cache_clear_success_tip'))
      setOtherSourceCleaning(false)
      cachedInfo = { ...cacheInfo, otherSourceKeys: [] }
      setCacheInfo(cachedInfo)
    })
  }

  const clearLyricCache = () => {
    if (!cacheInfo?.lyricKeys.length) return
    setLyricCleaning(true)
    void clearLyric(cacheInfo.lyricKeys).finally(() => {
      toast(t('setting_other_cache_clear_success_tip'))
      setLyricCleaning(false)
      setCacheInfo(cachedInfo)
    })
  }

  const loadingText = t('setting_other_cache_getting')
  return (
    <SubTitle title={t('setting__other_cache_manage')}>
      <View style={styles.container}>
        <CacheRow
          label={t('setting__other_resource_cache_clear')}
          value={cacheInfo?.resourceSize ?? loadingText}
          cleaning={resourceCleaning}
          disabled={!cacheInfo}
          onClear={clearResources}
        />
        <CacheRow
          label={t('setting__other_other_source_cache_clear')}
          value={cacheInfo ? `${cacheInfo.otherSourceKeys.length} 项` : loadingText}
          cleaning={otherSourceCleaning}
          disabled={!cacheInfo?.otherSourceKeys.length}
          onClear={clearOtherSourceCache}
        />
        <CacheRow
          label={t('setting__other_lyric_cache_clear')}
          value={cacheInfo ? `${cacheInfo.lyricKeys.length} 项` : loadingText}
          cleaning={lyricCleaning}
          disabled={!cacheInfo?.lyricKeys.length}
          onClear={clearLyricCache}
        />
        <MaxCache />
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  container: {
    gap: 0,
  },
  row: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    flex: 1,
  },
  value: {
    width: 104,
    paddingHorizontal: 4,
    textAlign: 'right',
  },
  buttonSlot: {
    width: 72,
    alignItems: 'flex-end',
  },
})
