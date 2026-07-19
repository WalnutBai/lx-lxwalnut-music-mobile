import { useTheme } from '@/store/theme/hook'
import { BorderRadius } from '@/theme'
import { createStyle } from '@/utils/tools'
import { memo, useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { View, type ViewProps, Image as _Image, StyleSheet, AppState } from 'react-native'
import FastImage, { type FastImageProps } from '@d11/react-native-fast-image'
import Text from './Text'
import { useLayout } from '@/utils/hooks'
export type { OnLoadEvent } from '@d11/react-native-fast-image'

export interface ImageProps extends ViewProps {
  style: FastImageProps['style']
  url?: string | number | null
  cache?: boolean
  resizeMode?: FastImageProps['resizeMode']
  onError?: (url: string | number) => void
}


export const defaultHeaders = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
}

// 将本地 file:// 路径规范化为合法 URI：先安全解码（还原已转义部分），再逐段 encodeURIComponent。
// 这样既能处理「已转义的 path」（幂等，不会重复编码），也能处理「未转义的 path」（原始特殊字符编码一次）。
// 用于兜底已入库老歌（meta.picUrl 存的是未转义路径）与新增歌曲（readPic 已返回转义路径）两种情形。
const normalizeFileUri = (uri: string): string => {
  if (!uri.startsWith('file://')) return uri
  const path = uri.slice('file://'.length)
  const encoded = path.split('/').map((segment) => {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      decoded = segment
    }
    return encodeURIComponent(decoded)
  }).join('/')
  return `file://${encoded}`
}

const EmptyPic = memo(({ style, nativeID }: { style: ImageProps['style'], nativeID: ImageProps['nativeID'] }) => {
  const theme = useTheme()
  const { onLayout, width } = useLayout()
  const size = width * 0.36

  return (
    <View style={StyleSheet.compose({ ...styles.emptyPic, backgroundColor: theme['c-primary-light-900-alpha-200'], gap: size * 0.1 }, style)} onLayout={onLayout} nativeID={nativeID}>
      <Text size={size} color={theme['c-primary-light-400-alpha-200']}>L</Text>
      <Text size={size} color={theme['c-primary-light-400-alpha-200']} style={styles.text}>X</Text>
    </View>
  )
})

const Image = memo(({ url, cache, resizeMode = FastImage.resizeMode.cover, style, onError, nativeID }: ImageProps) => {
  const [isError, setError] = useState(false)
  const urlRef = useRef(url)
  urlRef.current = url

  const handleError = useCallback(() => {
    setError(true)
    onError?.(urlRef.current!)
  }, [onError])

  useEffect(() => {
    setError(false)
  }, [url])

  // 当应用从后台返回前台时，重置错误状态以重试加载图片
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isError) {
        setError(false)
      }
    })
    return () => subscription.remove()
  }, [isError])

  let rawUri = typeof url == 'number'
    ? _Image.resolveAssetSource(url).uri
    : url?.startsWith('/')
      ? 'file://' + url
      : url

  // 本地 file:// 封面路径可能含未转义的特殊字符（%、空格、括号、中文等），
  // 必须做百分号转义，否则 Fresco 会当成非法 URI 导致封面加载失败。
  // 与播放器 playList.ts 的 toLocalFileUri / readPic 的 encodeFileUri 同一根因。
  // 在线 http(s) URL 原样返回，不受影响。
  let uri: string | undefined
  if (rawUri && rawUri.startsWith('file://')) {
    uri = normalizeFileUri(rawUri)
  } else {
    uri = rawUri
  }
  const showDefault = useMemo(() => !uri || isError, [isError, uri])
  return (
    showDefault ? <EmptyPic style={style} nativeID={nativeID} />
      : (
        <FastImage
          style={style}
          transition="fade"
          source={{
            uri: uri!,
            headers: defaultHeaders,
            priority: FastImage.priority.normal,
            cache: cache === false ? 'web' : 'immutable',
          }}
          onError={handleError}
          resizeMode={resizeMode}
          nativeID={nativeID}
        />
      )
  )
}, (prevProps, nextProps) => {
  return prevProps.url == nextProps.url &&
    prevProps.style == nextProps.style &&
    prevProps.nativeID == nextProps.nativeID
})

export const getSize = (uri: string, success: (width: number, height: number) => void, failure?: (error: any) => void) => {
  _Image.getSize(uri, success, failure)
}
export const clearMemoryCache = async() => {
  return Promise.all([FastImage.clearMemoryCache(), FastImage.clearDiskCache()])
}
export default Image

const styles = createStyle({
  emptyPic: {
    borderRadius: BorderRadius.normal,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    paddingLeft: 2,
  },
})
