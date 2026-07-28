import { useMemo, useState, useCallback, useEffect, useRef } from 'react'
import { View, ScrollView, Image, TouchableOpacity } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import Video, { type VideoRef } from 'react-native-video'

import { createStyle } from '@/utils/tools'
import { openUrl, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useAnnouncementInfo } from '@/store/announcement/hook'
import ModalContent from './ModalContent'
import { hideModal, dismissAnnouncement } from '@/core/announcement'
import announcementActions from '@/store/announcement/action'
import announcementImages from '@/resources/images/announcement'
import announcementVideos from '@/resources/medias'

const resolveImageSource = (url: string) => {
  if (url.startsWith('local://')) {
    const fileName = url.slice(8)
    const localImage = announcementImages[fileName]
    if (localImage) return localImage
    console.warn(`[Announcement] Local image not found: ${fileName}`)
    return null
  }
  return { uri: url }
}

const VideoPlayer = ({ source }: { source: any }) => {
  const videoRef = useRef<VideoRef>(null)
  const pausedRef = useRef(true)

  useEffect(() => {
    return () => {
      // 组件卸载时暂停并重置视频
      pausedRef.current = true
      videoRef.current?.seek(0)
    }
  }, [])

  return (
    <View style={styles.markdownVideoContainer}>
      <Video
        ref={videoRef}
        source={source}
        style={styles.markdownVideo}
        resizeMode="contain"
        paused={pausedRef.current}
        controls={true}
      />
    </View>
  )
}

const parseInlineMarkdown = (text: string, theme: any): React.ReactNode[] => {
  const parts: React.ReactNode[] = []
  // 支持: 链接、行内代码、粗体、斜体、彩色字体
  const regex = /\[([^\]]+)\]\(([^)]+)\)|`(.+?)`|\*\*(.+?)\*\*|\*(.+?)\*|<color=(.+?)>(.+?)<\/color>/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const beforeText = text.slice(lastIndex, match.index)
      if (beforeText) parts.push(beforeText)
    }
    if (match[1] && match[2]) {
      // 链接: [text](url)
      const linkText = match[1]
      const linkUrl = match[2]
      parts.push(
        <Text
          key={match.index}
          style={{ color: theme['c-primary'], textDecorationLine: 'underline' }}
          onPress={() => openUrl(linkUrl)}
        >
          {linkText}
        </Text>
      )
    } else if (match[3]) {
      // 行内代码: `code`
      parts.push(
        <Text key={match.index} style={[styles.markdownInlineCode, { color: theme['c-primary'] }]}>
          {match[3]}
        </Text>
      )
    } else if (match[4]) {
      // 粗体: **text**
      parts.push(
        <Text key={match.index} style={{ fontWeight: 'bold', color: theme['c-font'] }}>
          {match[4]}
        </Text>
      )
    } else if (match[5]) {
      // 斜体: *text*
      parts.push(
        <Text key={match.index} style={{ fontStyle: 'italic', color: theme['c-font'] }}>
          {match[5]}
        </Text>
      )
    } else if (match[6] && match[7]) {
      // 彩色字体: <color=#FF0000>text</color>
      parts.push(
        <Text key={match.index} style={{ color: match[6] }}>
          {match[7]}
        </Text>
      )
    }
    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }

  return parts.length > 0 ? parts : [text]
}

const CodeBlock = ({ code, theme }: { code: string; theme: any }) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(() => {
    Clipboard.setString(code)
    setCopied(true)
    toast('已复制')
    setTimeout(() => setCopied(false), 2000)
  }, [code])

  return (
    <View style={[styles.markdownCodeBlock, { backgroundColor: theme['c-content-background'] }]}>
      <TouchableOpacity style={styles.copyBtn} onPress={handleCopy}>
        <Text style={[styles.copyBtnText, { color: copied ? theme['c-primary'] : theme['c-font-label'] }]}>
          {copied ? '已复制' : '复制'}
        </Text>
      </TouchableOpacity>
      <Text style={[styles.markdownCodeText, { color: theme['c-font'] }]} selectable>
        {code}
      </Text>
    </View>
  )
}

const MarkdownText = ({ content }: { content: string }) => {
  const theme = useTheme()

  const elements = useMemo(() => {
    const result: React.ReactNode[] = []
    const lines = content.split('\n')
    let i = 0

    while (i < lines.length) {
      const line = lines[i]

      // 代码块: ```
      if (line.trim().startsWith('```')) {
        const codeLines: string[] = []
        i++
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i])
          i++
        }
        i++ // 跳过结束的 ```
        result.push(
          <CodeBlock key={`code-${i}`} code={codeLines.join('\n')} theme={theme} />
        )
        continue
      }

      // 视频: [video](url)
      const videoMatch = line.match(/^\[video\]\((.*?)\)$/)
      if (videoMatch) {
        const [, url] = videoMatch
        if (url && url.trim() !== '') {
          let videoSource: any = { uri: url }
          // 支持 local:// 前缀的本地视频
          if (url.startsWith('local://')) {
            const fileName = url.slice(8)
            const localVideo = announcementVideos[fileName]
            if (localVideo) {
              videoSource = localVideo
            } else {
              console.warn(`[Announcement] Local video not found: ${fileName}`)
            }
          }
          result.push(<VideoPlayer key={`video-${i}`} source={videoSource} />)
        }
        i++
        continue
      }

      // 图片: ![alt](url) 或 ![alt][size](url)
      const imageMatch = line.match(/^!\[(.*?)\](?:\[(\d+)\])?\((.*?)\)$/)
      if (imageMatch) {
        const [, alt, sizeStr, url] = imageMatch
        if (url && url.trim() !== '') {
          const imageSource = resolveImageSource(url)
          if (imageSource) {
            const size = sizeStr ? parseInt(sizeStr, 10) : 100
            const imageStyle = size !== 100
              ? { width: `${size}%` as any, height: 150 * (size / 100), alignSelf: 'center' as const, borderRadius: 4 }
              : styles.markdownImage
            result.push(
              <Image
                key={`img-${i}`}
                source={imageSource}
                style={imageStyle}
                resizeMode="contain"
                accessibilityLabel={alt}
              />
            )
          }
        }
        i++
        continue
      }

      if (line.startsWith('# ')) {
        result.push(<Text key={i} style={[styles.markdownH1, { color: theme['c-font'] }]}>{line.slice(2)}</Text>)
      } else if (line.startsWith('## ')) {
        result.push(<Text key={i} style={[styles.markdownH2, { color: theme['c-font'] }]}>{line.slice(3)}</Text>)
      } else if (line.startsWith('### ')) {
        result.push(<Text key={i} style={[styles.markdownH3, { color: theme['c-font'] }]}>{line.slice(4)}</Text>)
      } else if (line.match(/^(\s*)[-*]\s/)) {
        const indent = line.match(/^(\s*)/)?.[0].length ?? 0
        const content = line.replace(/^\s*[-*]\s/, '')
        const parsed = parseInlineMarkdown(content, theme)
        const paddingLeft = 10 + Math.floor(indent / 2) * 12
        result.push(<Text key={i} style={[styles.markdownListItem, { color: theme['c-font'], paddingLeft }]}>• {parsed}</Text>)
      } else if (line.match(/^\s*\d+\.\s/)) {
        const indent = line.match(/^(\s*)/)?.[0].length ?? 0
        const parsed = parseInlineMarkdown(line.trim(), theme)
        const paddingLeft = 10 + Math.floor(indent / 2) * 12
        result.push(<Text key={i} style={[styles.markdownListItem, { color: theme['c-font'], paddingLeft }]}>{parsed}</Text>)
      } else if (line.startsWith('> ')) {
        result.push(<Text key={i} style={[styles.markdownQuote, { color: theme['c-font-label'] }]}>{line.slice(2)}</Text>)
      } else if (line.startsWith('---') || line.startsWith('***')) {
        result.push(<View key={i} style={[styles.markdownDivider, { backgroundColor: theme['c-border-background'] }]} />)
      } else if (line.trim() === '') {
        result.push(<View key={i} style={styles.markdownEmptyLine} />)
      } else {
        const parsed = parseInlineMarkdown(line, theme)
        result.push(<Text key={i} style={[styles.markdownParagraph, { color: theme['c-font'] }]}>{parsed}</Text>)
      }
      i++
    }

    return result
  }, [content, theme])

  return <View>{elements}</View>
}

const AnnouncementModal = ({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const { announcementInfo } = useAnnouncementInfo()
  const [isVisible, setIsVisible] = useState(true)
  const [currentPage, setCurrentPage] = useState(0)

  console.log('[AnnouncementModal] 组件挂载/渲染', {
    componentId,
    hasAnnouncementInfo: !!announcementInfo,
    announcementId: announcementInfo?.announcementId,
    title: announcementInfo?.title,
    isVisible,
  })

  useEffect(() => {
    console.log('[AnnouncementModal] useEffect 挂载')
    return () => {
      console.log('[AnnouncementModal] useEffect 卸载')
      dismissAnnouncement()
      announcementActions.setShowModal(false)
    }
  }, [])

  const pages = useMemo(() => {
    if (!announcementInfo) return []
    if (Array.isArray(announcementInfo.content)) return announcementInfo.content
    return [announcementInfo.content]
  }, [announcementInfo])

  const images = useMemo(() => {
    if (!announcementInfo?.image) return []
    if (Array.isArray(announcementInfo.image)) return announcementInfo.image
    return [announcementInfo.image]
  }, [announcementInfo])

  const totalPages = pages.length
  const isMultiPage = totalPages > 1

  const enabledButtons = useMemo(() => {
    if (!announcementInfo?.buttons) return []
    return announcementInfo.buttons.filter(btn => btn.enabled !== false)
  }, [announcementInfo])

  const handleClose = async () => {
    await dismissAnnouncement()
    setIsVisible(false)
    setTimeout(() => {
      hideModal(componentId)
    }, 100)
  }

  const handleButtonPress = (btn: { text: string; url: string; action?: string }) => {
    if (btn.action === 'nextPage' && currentPage < totalPages - 1) {
      setCurrentPage(currentPage + 1)
      return
    }
    if (btn.action === 'prevPage' && currentPage > 0) {
      setCurrentPage(currentPage - 1)
      return
    }
    if (btn.url && btn.url.trim() !== '') {
      void openUrl(btn.url)
    }
    void handleClose()
  }

  if (!announcementInfo || !isVisible) return null

  const currentContent = pages[currentPage] || ''

  return (
    <ModalContent>
      <View style={styles.main}>
        <Text style={[styles.title, { color: theme['c-font'] }]}>
          {announcementInfo.title}
        </Text>
        {(() => {
          const img = images[currentPage]
          if (!img) return null
          const imgList = Array.isArray(img) ? img : [img]
          return imgList.map((url, idx) => {
            if (!url || url.trim() === '') return null
            const imageSource = resolveImageSource(url)
            return imageSource ? (
              <Image
                key={idx}
                source={imageSource}
                style={styles.image}
                resizeMode="contain"
              />
            ) : null
          })
        })()}
        <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
          <MarkdownText content={currentContent} />
        </ScrollView>
        {isMultiPage ? (
          <View style={styles.pageIndicator}>
            <Text style={[styles.pageText, { color: theme['c-font-label'] }]}>
              {currentPage + 1} / {totalPages}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.btns}>
        {enabledButtons.length > 0 ? (
          <View style={[styles.btnRow, { justifyContent: 'space-between' }]}>
            {enabledButtons.map((btn, index) => (
              <TouchableOpacity
                key={index}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme['c-button-background'] },
                  btn.action === 'prevPage' && currentPage === 0 && styles.disabledBtn,
                  btn.action === 'nextPage' && currentPage === totalPages - 1 && styles.disabledBtn,
                ]}
                onPress={() => handleButtonPress(btn)}
                disabled={(btn.action === 'prevPage' && currentPage === 0) || (btn.action === 'nextPage' && currentPage === totalPages - 1)}
              >
                <Text color={theme['c-button-font']}>{btn.text}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    </ModalContent>
  )
}

const styles = createStyle({
  main: {
    flexShrink: 1,
    marginTop: 15,
    marginLeft: 15,
    marginRight: 15,
    marginBottom: 10,
  },
  image: {
    width: '100%',
    height: 120,
    maxHeight: 120,
    marginBottom: 10,
    borderRadius: 8,
  },
  content: {
    flexGrow: 0,
    maxHeight: 250,
  },
  title: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 15,
    fontWeight: 'bold',
  },
  btns: {
    paddingBottom: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
    minWidth: 80,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 8,
    paddingRight: 8,
    alignItems: 'center',
    borderRadius: 4,
    marginHorizontal: 4,
  },
  markdownH1: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 10,
    marginTop: 10,
  },
  markdownH2: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
    marginTop: 8,
  },
  markdownH3: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 6,
    marginTop: 6,
  },
  markdownParagraph: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 4,
  },
  markdownListItem: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 2,
    paddingLeft: 10,
  },
  markdownQuote: {
    fontSize: 13,
    lineHeight: 20,
    paddingLeft: 10,
    borderLeftWidth: 3,
    borderLeftColor: '#ccc',
    marginBottom: 4,
  },
  markdownDivider: {
    height: 1,
    marginVertical: 10,
  },
  markdownEmptyLine: {
    height: 8,
  },
  markdownImage: {
    width: '100%',
    height: 150,
    maxHeight: 150,
    marginVertical: 8,
    borderRadius: 4,
  },
  markdownVideoContainer: {
    width: '100%',
    height: 220,
    marginVertical: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  markdownVideo: {
    width: '100%',
    height: '100%',
  },
  markdownInlineCode: {
    fontFamily: 'monospace',
    backgroundColor: 'rgba(128, 128, 128, 0.15)',
    paddingHorizontal: 4,
    borderRadius: 3,
    fontSize: 13,
  },
  markdownCodeBlock: {
    padding: 10,
    marginVertical: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(128, 128, 128, 0.3)',
  },
  markdownCodeText: {
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 18,
  },
  copyBtn: {
    alignSelf: 'flex-end',
    marginBottom: 6,
  },
  copyBtnText: {
    fontSize: 11,
  },
  pageIndicator: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  pageText: {
    fontSize: 12,
  },
  disabledBtn: {
    opacity: 0.4,
  },
})

export default AnnouncementModal
