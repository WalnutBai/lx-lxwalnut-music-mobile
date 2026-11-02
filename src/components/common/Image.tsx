import { useTheme } from '@/store/theme/hook'
import { BorderRadius } from '@/theme'
import { createStyle } from '@/utils/tools'
import { memo, useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { View, type ViewProps, Image as _Image, StyleSheet, AppState } from 'react-native'
import FastImage, { type FastImageProps } from '@d11/react-native-fast-image'
import Text from './Text'
import { useLayout } from '@/utils/hooks'
export type { OnLoadEvent } from '@d11/react-native-fast-image'

interface ImageProps extends ViewProps {
  style: FastImageProps['style']
  url?: string | number | null
  cache?: boolean
  resizeMode?: FastImageProps['resizeMode']
  onError?: (url: string | number) => void
}

export const defaultHeaders = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
}

const normalizeFileUri = (uri: string): string => {
  if (!uri.startsWith('file://')) return uri
  const path = uri.slice('file://'.length)
  const encoded = path
    .split('/')
    .map((segment) => {
      let decoded: string
      try {
        decoded = decodeURIComponent(segment)
      } catch {
        decoded = segment
      }
      return encodeURIComponent(decoded)
    })
    .join('/')
  return `file://${encoded}`
}

const EmptyPic = memo(
  ({ style, nativeID }: { style: ImageProps['style']; nativeID: ImageProps['nativeID'] }) => {
    const theme = useTheme()
    const { onLayout, width } = useLayout()
    const size = width * 0.36

    return (
      <View
        style={StyleSheet.compose(
          {
            ...styles.emptyPic,
            backgroundColor: theme['c-primary-light-900-alpha-200'],
            gap: size * 0.1,
          },
          style
        )}
        onLayout={onLayout}
        nativeID={nativeID}
      >
        <Text size={size} color={theme['c-primary-light-400-alpha-200']}>
          L
        </Text>
        <Text size={size} color={theme['c-primary-light-400-alpha-200']} style={styles.text}>
          X
        </Text>
      </View>
    )
  }
)

const Image = memo(
  ({
    url,
    cache,
    resizeMode = FastImage.resizeMode.cover,
    style,
    onError,
    nativeID,
  }: ImageProps) => {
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

    useEffect(() => {
      const subscription = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active' && isError) {
          setError(false)
        }
      })
      return () => subscription.remove()
    }, [isError])

    let rawUri =
      typeof url == 'number'
        ? _Image.resolveAssetSource(url).uri
        : url?.startsWith('/')
          ? 'file://' + url
          : url

    let uri: string | undefined
    if (rawUri && rawUri.startsWith('file://')) {
      uri = normalizeFileUri(rawUri)
    } else {
      uri = rawUri
    }
    const showDefault = useMemo(() => !uri || isError, [isError, uri])
    return showDefault ? (
      <EmptyPic style={style} nativeID={nativeID} />
    ) : (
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
  },
  (prevProps, nextProps) => {
    return (
      prevProps.url == nextProps.url &&
      prevProps.style == nextProps.style &&
      prevProps.nativeID == nextProps.nativeID
    )
  }
)

export const getSize = (
  uri: string,
  success: (width: number, height: number) => void,
  failure?: (error: any) => void
) => {
  _Image.getSize(uri, success, failure)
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
