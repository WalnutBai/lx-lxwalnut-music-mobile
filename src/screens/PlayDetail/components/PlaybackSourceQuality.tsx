import { memo, useRef } from 'react'
import { TouchableOpacity } from 'react-native'

import Badge, { type BadgeType } from '@/components/common/Badge'
import Text from '@/components/common/Text'
import { usePlayMusicInfo, usePlayQuality, useStatusText } from '@/store/player/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { isWebDAVMusicInfo } from '@/utils/webdav'
import QualitySelectPopup, { type QualitySelectPopupType } from './QualitySelectPopup'

const QUALITY_BADGES: Record<LX.Quality, { text: string; type: BadgeType }> = {
  master: { text: 'Master', type: 'master' },
  atmos_plus: { text: 'Atmos+', type: 'atmos_plus' },
  atmos: { text: 'Atmos', type: 'atmos' },
  hires: { text: 'Hi-Res', type: 'hires' },
  flac: { text: 'SQ', type: 'sq' },
  '320k': { text: 'HQ', type: 'hq' },
  '192k': { text: '192K', type: 'grey' },
  '128k': { text: '128K', type: 'grey' },
}

const SOURCE_LABELS: Record<string, string> = {
  wy: 'WY',
  tx: 'TX',
  kw: 'KW',
  kg: 'KG',
  mg: 'MG',
  bilibili: 'B站',
  webdav: 'WebDAV',
}

const SOURCE_COLORS: Record<string, string> = {
  wy: '#e74c3c',
  tx: '#fece00',
  kw: '#2ecc71',
  kg: '#25d1da',
  mg: '#9b59b6',
  bilibili: '#00a1d6',
  webdav: '#3498db',
}

export default memo(({ compact = false }: { compact?: boolean }) => {
  const qualityPopupRef = useRef<QualitySelectPopupType>(null)
  const playQuality = usePlayQuality()
  const playMusicInfo = usePlayMusicInfo()
  const statusText = useStatusText() ?? ''
  // 显示来源 / 显示音质是「四套独立配置」字段，按当前方向档案读取（详见 usePlayDetailProfileValue）
  const isShowSource = usePlayDetailProfileValue('playDetail.isShowSource')
  const isShowQuality = usePlayDetailProfileValue('playDetail.isShowQuality')
  const musicInfo = playMusicInfo.musicInfo
  const isLoading =
    statusText.includes('尝试切换') ||
    statusText.includes('歌曲链接获取中') ||
    statusText.includes('获取中')
  const isWebDAV = isWebDAVMusicInfo(musicInfo)
  const isLocal = musicInfo?.source === 'local'
  const localQuality = isLocal
    ? (musicInfo.meta as LX.Music.MusicInfoMeta_local)?.quality
    : undefined
  const localQualityBadge = localQuality
    ? QUALITY_BADGES[localQuality] || { text: 'Ciallo', type: 'sq' as BadgeType }
    : { text: '未知', type: 'grey' as BadgeType }
  const qualityBadge = isLoading
    ? { text: 'Ciallo', type: 'sq' as BadgeType }
    : isLocal
      ? localQualityBadge
      : QUALITY_BADGES[playQuality] || { text: 'Ciallo', type: 'sq' as BadgeType }
  const sourceKey = isWebDAV ? 'webdav' : playMusicInfo.actualSource || musicInfo?.source || ''
  const sourceLabel = SOURCE_LABELS[sourceKey] || sourceKey.toUpperCase()
  const sourceColor = SOURCE_COLORS[sourceKey] || '#888888'

  return (
    <>
      {!!sourceKey && isShowSource && (
        <Text style={{ color: sourceColor, fontSize: 12, fontWeight: 'bold' }}>{sourceLabel}</Text>
      )}
      {!isWebDAV && isShowQuality && (
        <TouchableOpacity onPress={isLocal ? undefined : () => qualityPopupRef.current?.show()}>
          <Badge type={qualityBadge.type} size={12} bold>
            {qualityBadge.text}
          </Badge>
        </TouchableOpacity>
      )}
      <QualitySelectPopup ref={qualityPopupRef} compact={compact} />
    </>
  )
})
