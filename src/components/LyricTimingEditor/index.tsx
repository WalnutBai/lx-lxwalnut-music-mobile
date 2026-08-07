import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
} from 'react'
import { View, ScrollView, TouchableOpacity, TextInput } from 'react-native'
import Popup, { type PopupType } from '@/components/common/Popup'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { getPosition, getDuration } from '@/plugins/player'
import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import { LOCAL_MUSIC_LIST_ID } from '@/screens/Home/Views/LocalMusic/config'
import TrackPlayer from 'react-native-track-player'
import {
  splitLyricLines,
  parseLxlyricLines,
  generateLxlyric,
  generateLrc,
  type LyricLineInput,
} from '@/utils/lxlyricGen'

export interface LyricTimingResult {
  /** 对齐后的行级 LRC（与 lxlyric 同序同结构） */
  lrc: string
  /** 生成的逐字歌词串 */
  lxlyric: string
}

export interface LyricTimingEditorProps {
  /** 当前编辑的本地歌曲信息（用于直接播放打轴） */
  musicInfo: LX.Music.MusicInfo | null
  /** 保存回调：回写对齐的 LRC 与逐字歌词 */
  onSave: (result: LyricTimingResult) => void
}

export interface LyricTimingEditorType {
  show: (initialLyric: string, initialLxlyric: string) => void
}

const LyricTimingEditor = forwardRef<LyricTimingEditorType, LyricTimingEditorProps,>(
  (props, ref) => {
    const t = useI18n()
    const theme = useTheme()
    const popupRef = useRef<PopupType>(null)
    const [visible, setVisible] = useState(false)
    const [mode, setMode] = useState<'timing' | 'import'>('timing')
    const [lines, setLines] = useState<LyricLineInput[]>([])
    const [posMs, setPosMs] = useState(0)
    const [durationMs, setDurationMs] = useState(0)
    const [isPlaying, setIsPlaying] = useState(false)
    const [importText, setImportText] = useState('')
    const [preview, setPreview] = useState('')
    const posTimer = useRef<ReturnType<typeof setInterval> | null>(null)

    const loadLines = useCallback((initialLyric: string, initialLxlyric: string) => {
      if (initialLxlyric) {
        const parsed = parseLxlyricLines(initialLxlyric)
        if (parsed.length) {
          setLines(parsed)
          return
        }
      }
      setLines(splitLyricLines(initialLyric))
    }, [])

    const handleShow = (initialLyric: string, initialLxlyric: string) => {
      loadLines(initialLyric, initialLxlyric)
      setMode('timing')
      setImportText('')
      setPreview('')
      setPosMs(0)
      setDurationMs(0)
      setIsPlaying(false)
      setVisible(true)
      popupRef.current?.setVisible(true)
    }
    useImperativeHandle(ref, () => ({ show: handleShow }))

    // 打轴模式下轮询当前播放进度，作为打点时间源
    useEffect(() => {
      if (!visible) return
      const tick = () => {
        getPosition()
          .then((p: number) => setPosMs(Math.max(0, Math.round(p * 1000))))
          .catch(() => {})
        getDuration()
          .then((d: number) => setDurationMs(Math.max(0, Math.round(d * 1000))))
          .catch(() => {})
      }
      tick()
      posTimer.current = setInterval(tick, 200)
      return () => {
        if (posTimer.current) clearInterval(posTimer.current)
      }
    }, [visible])

    const fmt = (ms: number) => {
      const total = Math.max(0, Math.round(ms))
      const m = Math.floor(total / 60000)
      const s = Math.floor((total % 60000) / 1000)
      const f = Math.floor((total % 1000) / 100)
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${f}`
    }

    const handlePlayPause = async () => {
      try {
        if (isPlaying) {
          await TrackPlayer.pause()
          setIsPlaying(false)
        } else {
          if (props.musicInfo) {
            await setTempList(LOCAL_MUSIC_LIST_ID, [props.musicInfo as any])
            playList(LIST_IDS.TEMP, 0)
          }
          setIsPlaying(true)
        }
      } catch (e) {
        console.log('[打轴] 播放失败', e)
      }
    }

    const setLineTime = (i: number, time: number) => {
      setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, time } : l)))
    }
    const nudge = (i: number, delta: number) => {
      setLines((prev) =>
        prev.map((l, idx) => (idx === i ? { ...l, time: Math.max(0, l.time + delta) } : l))
      )
    }

    const handleImportParse = () => {
      const txt = importText.trim()
      if (!txt) return
      // 检测是否为逐字歌词（含 <start,dur> 标记）→ 直接复用
      if (/\[\d+:\d+[.:]\d+\]<[^>]*>/.test(txt)) {
        const parsed = parseLxlyricLines(txt)
        if (parsed.length) {
          setLines(parsed)
          setMode('timing')
          toast(t('lyric_timing_imported'))
          return
        }
      }
      // 否则按 LRC / 纯文本解析
      setLines(splitLyricLines(txt))
      setMode('timing')
      toast(t('lyric_timing_imported'))
    }

    const doPreview = () => {
      setPreview(generateLxlyric(lines, durationMs))
    }

    const handleSave = () => {
      const lrc = generateLrc(lines)
      const lxlyric = generateLxlyric(lines, durationMs)
      if (!lxlyric) {
        toast(t('lyric_timing_save_empty'))
        return
      }
      props.onSave({ lrc, lxlyric })
      popupRef.current?.setVisible(false)
    }

    const themed = createStyle({
      bar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: theme['c-border-color'],
      },
      playBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: theme['c-primary-alpha-800'],
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 10,
      },
      posText: {
        fontSize: 13,
        color: theme['c-font'],
        fontFamily: 'monospace',
      },
      tabBar: {
        flexDirection: 'row',
        paddingHorizontal: 10,
        paddingVertical: 6,
      },
      tab: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 14,
        marginRight: 8,
      },
      tabActive: {
        backgroundColor: theme['c-primary-alpha-800'],
      },
      tabText: {
        fontSize: 13,
      },
      tabTextActive: {
        color: theme['c-primary-font'],
      },
      lineRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: theme['c-border-color'],
      },
      lineIndex: {
        width: 22,
        fontSize: 11,
        color: theme['c-font-label'],
        textAlign: 'center',
      },
      lineText: {
        flex: 1,
        fontSize: 13,
        color: theme['c-font'],
      },
      lineTime: {
        fontSize: 12,
        color: theme['c-primary'],
        fontFamily: 'monospace',
        minWidth: 64,
        textAlign: 'center',
      },
      lineTimeUnset: {
        color: theme['c-font-label'],
      },
      iconBtn: {
        paddingHorizontal: 6,
        paddingVertical: 4,
      },
      captureBtn: {
        backgroundColor: theme['c-primary-alpha-800'],
        borderRadius: 12,
        paddingHorizontal: 8,
        paddingVertical: 4,
      },
      captureText: {
        fontSize: 11,
        color: theme['c-primary-font'],
      },
      bottomBar: {
        flexDirection: 'row',
        padding: 10,
        borderTopWidth: 1,
        borderTopColor: theme['c-border-color'],
      },
      actionBtn: {
        flex: 1,
        height: 38,
        borderRadius: 6,
        justifyContent: 'center',
        alignItems: 'center',
        marginHorizontal: 4,
      },
      actionPrimary: {
        backgroundColor: theme['c-primary-alpha-800'],
      },
      actionGhost: {
        borderWidth: 1,
        borderColor: theme['c-border-color'],
      },
      actionText: {
        fontSize: 14,
      },
      actionTextPrimary: {
        color: theme['c-primary-font'],
      },
      importArea: {
        margin: 10,
        borderWidth: 1,
        borderColor: theme['c-border-color'],
        borderRadius: 6,
        padding: 8,
        height: 180,
        textAlignVertical: 'top',
        fontSize: 12,
        color: theme['c-font'],
      },
      preview: {
        margin: 10,
        backgroundColor: theme['c-content-background'],
        borderRadius: 6,
        padding: 8,
        maxHeight: 160,
      },
      previewText: {
        fontSize: 11,
        color: theme['c-font-label'],
        fontFamily: 'monospace',
      },
      hint: {
        fontSize: 12,
        color: theme['c-font-label'],
        paddingHorizontal: 10,
        paddingBottom: 6,
      },
    })

    return (
      <Popup
        ref={popupRef}
        title={t('lyric_timing_title')}
        onHide={() => setVisible(false)}
      >
        {visible ? (
          <View style={{ maxHeight: '70%' }}>
            {/* 模式切换 */}
            <View style={themed.tabBar}>
              <TouchableOpacity
                style={[themed.tab, mode === 'timing' && themed.tabActive]}
                onPress={() => setMode('timing')}
              >
                <Text style={[themed.tabText, mode === 'timing' && themed.tabTextActive]}>
                  {t('lyric_timing_mode_timing')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[themed.tab, mode === 'import' && themed.tabActive]}
                onPress={() => setMode('import')}
              >
                <Text style={[themed.tabText, mode === 'import' && themed.tabTextActive]}>
                  {t('lyric_timing_mode_import')}
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'timing' ? (
              <View>
                {/* 播放控制 + 实时进度 */}
                <View style={themed.bar}>
                  <TouchableOpacity style={themed.playBtn} onPress={handlePlayPause}>
                    <Icon name={isPlaying ? 'pause' : 'play'} style={{ color: theme['c-primary-font'] }} size={16} />
                  </TouchableOpacity>
                  <Text style={themed.posText}>
                    {fmt(posMs)} / {durationMs ? fmt(durationMs) : '--:--.--'}
                  </Text>
                </View>
                <Text style={themed.hint}>{t('lyric_timing_hint')}</Text>
                {/* 逐行列表 */}
                <ScrollView style={{ maxHeight: 320 }}>
                  {lines.map((line, i) => (
                    <View style={themed.lineRow} key={i}>
                      <Text style={themed.lineIndex}>{i + 1}</Text>
                      <Text style={themed.lineText} numberOfLines={1}>
                        {line.text || '—'}
                      </Text>
                      <Text style={[themed.lineTime, !line.time && themed.lineTimeUnset]}>
                        {line.time ? fmt(line.time) : t('lyric_timing_not_set')}
                      </Text>
                      <TouchableOpacity style={themed.iconBtn} onPress={() => nudge(i, -100)}>
                        <Text style={themed.posText}>-0.1</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={themed.iconBtn} onPress={() => nudge(i, 100)}>
                        <Text style={themed.posText}>+0.1</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={themed.captureBtn}
                        onPress={() => setLineTime(i, posMs)}
                      >
                        <Text style={themed.captureText}>{t('lyric_timing_set_current')}</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : (
              <View>
                <TextInput
                  style={themed.importArea}
                  multiline
                  placeholder={t('lyric_timing_import_placeholder')}
                  placeholderTextColor={theme['c-font-label']}
                  value={importText}
                  onChangeText={setImportText}
                />
                <TouchableOpacity style={[themed.actionBtn, themed.actionGhost, { margin: 10 }]} onPress={handleImportParse}>
                  <Text style={themed.actionText}>{t('lyric_timing_parse')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 预览 + 保存 */}
            <TouchableOpacity style={[themed.actionBtn, themed.actionGhost, { marginHorizontal: 10 }]} onPress={doPreview}>
              <Text style={themed.actionText}>{t('lyric_timing_preview')}</Text>
            </TouchableOpacity>
            {preview ? (
              <ScrollView style={themed.preview}>
                <Text style={themed.previewText}>{preview}</Text>
              </ScrollView>
            ) : null}

            <View style={themed.bottomBar}>
              <TouchableOpacity
                style={[themed.actionBtn, themed.actionGhost]}
                onPress={() => popupRef.current?.setVisible(false)}
              >
                <Text style={themed.actionText}>{t('lyric_timing_cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[themed.actionBtn, themed.actionPrimary]} onPress={handleSave}>
                <Text style={[themed.actionText, themed.actionTextPrimary]}>
                  {t('lyric_timing_save')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </Popup>
    )
  }
)

export default LyricTimingEditor
