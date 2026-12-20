import { memo, useMemo } from 'react'
import { View } from 'react-native'
import Text from '@/components/common/Text'
import { toast } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import AkField from '../Sync/AkField'
import { useAk } from '../../prts/useAk'

const MAX_SIZE = 1024 * 1024 * 1024

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const cacheSize = useSettingValue('player.cacheSize')
  const setCacheSize = (size: string) => {
    updateSetting({ 'player.cacheSize': size })
  }

  const size = useMemo(() => {
    let size: number | string = parseInt(cacheSize)
    if (size == 0 || Number.isNaN(size)) size = ''
    return size.toString()
  }, [cacheSize])

  const commitSize = (text: string) => {
    let next: number | string = parseInt(text)
    if (Number.isNaN(next) || next < 0) next = ''
    else if (next > MAX_SIZE) next = MAX_SIZE
    next = next.toString()
    if (cacheSize == next) return
    setCacheSize(next)
    toast(t('setting_play_cache_size_save_tip'))
  }

  return (
    <View
      style={{
        minHeight: s(30),
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(16),
        paddingRight: s(12),
      }}
    >
      <Text size={14} color={ak.fg} numberOfLines={1} style={{ flex: 1, paddingRight: s(8) }}>
        {t('setting_play_cache_size')}
      </Text>
      <View style={{ width: s(104), marginRight: s(12) }}>
        <AkField
          inline
          width={104}
          value={size}
          onCommit={commitSize}
          keyboardType="number-pad"
          placeholder={t('setting_play_cache_size_no_cache')}
        />
      </View>
    </View>
  )
})

