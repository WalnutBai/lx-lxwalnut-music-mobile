import { useRef, useImperativeHandle, forwardRef, useState } from 'react'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import { View } from 'react-native'
import { TEMP_FILE_PATH, createStyle, toast } from '@/utils/tools'
import {
  readMetadata,
  readPic,
  readLyric,
  writeMetadata,
  writePic,
  writeLyric,
} from '@/utils/localMediaMetadata'
import { useUnmounted } from '@/utils/hooks'
import MetadataForm, { defaultData, type Metadata, type MetadataFormType } from './MetadataForm'
import { log } from '@/utils/log'
import { formatPlayTime2 } from '@/utils'
import { unlink, rename, existsFile, readDir, stat } from '@/utils/fs'
import { saveEditedLyric, getPlayerLyric } from '@/utils/data'

export type { Metadata }

export interface MetadataEditType {
  show: (filePath: string, musicInfo?: LX.Music.MusicInfo) => void
}
export interface MetadataEditProps {
  onUpdate: (info: Metadata) => void
}

export default forwardRef<MetadataEditType, MetadataEditProps>((props, ref) => {
  const alertRef = useRef<ConfirmAlertType>(null)
  const metadataFormRef = useRef<MetadataFormType>(null)
  const filePath = useRef<string>('')
  const metadata = useRef<Metadata>({ ...defaultData })
  const [visible, setVisible] = useState(false)
  const [processing, setProcessing] = useState(false)
  const isUnmounted = useUnmounted()
  const musicInfoRef = useRef<LX.Music.MusicInfo | null>(null)

  const handleShow = (filePath: string, musicInfo?: LX.Music.MusicInfo) => {
    musicInfoRef.current = musicInfo || null
    alertRef.current?.setVisible(true)
    console.log(`METADATA_EDIT event=read_started path=${filePath}`)
    void Promise.all([
      readMetadata(filePath),
      readPic(filePath).catch(() => ''),
      readLyric(filePath, false).catch(() => ''),
    ]).then(async ([_metadata, pic, lyric]) => {
      console.log(`METADATA_EDIT event=read_finished metadata=${JSON.stringify(_metadata)} has_cover=${pic ? 'yes' : 'no'} has_lyric=${lyric ? 'yes' : 'no'}`)
      if (!_metadata) {
        console.log(`METADATA_EDIT event=read_empty action=use_filename_as_title`)
        // 尝试从文件名提取歌名
        const fileName = filePath.split('/').pop() || ''
        const nameWithoutExt = fileName.replace(/\.[^.]+$/, '')
        metadata.current = {
          name: nameWithoutExt,
          singer: '',
          albumName: '',
          pic,
          interval: '',
          lyric,
          lxlyric: '',
        }
      } else {
        metadata.current = {
          name: _metadata.name,
          singer: _metadata.singer,
          albumName: _metadata.albumName,
          pic,
          interval: formatPlayTime2(_metadata.interval),
          lyric,
          lxlyric: '',
        }
      }
      requestAnimationFrame(() => {
        metadataFormRef.current?.setForm(filePath, metadata.current)
      })
      // 读取已保存的逐字歌词（_edited），供打轴编辑器预填
      if (musicInfoRef.current) {
        void getPlayerLyric(musicInfoRef.current)
          .then((info) => {
            if (isUnmounted.current) return
            metadata.current.lxlyric = info.lxlyric || ''
            metadataFormRef.current?.setForm(filePath, metadata.current)
          })
          .catch(() => {})
      }
    })
  }
  useImperativeHandle(ref, () => ({
    show(path, musicInfo) {
      filePath.current = path
      if (visible) handleShow(path, musicInfo)
      else {
        setVisible(true)
        requestAnimationFrame(() => {
          handleShow(path, musicInfo)
        })
      }
    },
  }))

  const handleUpdate = async () => {
    if (!metadataFormRef.current) return
    let _metadata = metadataFormRef.current.getForm() as Metadata & { fileName?: string; originalFileName?: string }
    if (!_metadata.name) {
      toast(global.i18n.t('metadata_edit_modal_tip'), 'long')
      return
    }
    console.log(`METADATA_EDIT event=save_started`)
    console.log(`METADATA_EDIT event=save_context path=${filePath.current}`)
    console.log(`METADATA_EDIT event=save_context title=${_metadata.name}`)
    console.log(`METADATA_EDIT event=save_context singer=${_metadata.singer || 'empty'}`)
    console.log(`METADATA_EDIT event=save_context album=${_metadata.albumName || 'empty'}`)
    console.log(`METADATA_EDIT event=save_context original_title=${metadata.current.name || 'empty'}`)
    console.log(`METADATA_EDIT event=save_context file_name=${_metadata.fileName || 'empty'}`)
    console.log(`METADATA_EDIT event=save_context original_file_name=${_metadata.originalFileName || 'empty'}`)
    
    // 检查文件是否存在
    const fileExists = await existsFile(filePath.current)
    console.log(`METADATA_EDIT event=save_context file_exists=${fileExists}`)
    
    // 读取目录内容，检查实际文件名
    const dirPath = filePath.current.substring(0, filePath.current.lastIndexOf('/'))
    const dirFiles = await readDir(dirPath).catch(() => [])
    const matchingFiles = dirFiles.filter(f => f.name.includes('向远端') || f.name.includes('5caa25ca'))
    console.log(`METADATA_EDIT event=matched_files files=${JSON.stringify(matchingFiles.map(f => f.name))}`)
    
    setProcessing(true)
    let isUpdated = false
    try {
      // 重命名文件
      if (_metadata.fileName && _metadata.originalFileName && _metadata.fileName !== _metadata.originalFileName) {
        console.log(`METADATA_EDIT event=rename from=${_metadata.originalFileName} to=${_metadata.fileName}`)
        const lastSlashIndex = filePath.current.lastIndexOf('/')
        const newFilePath = filePath.current.substring(0, lastSlashIndex + 1) + _metadata.fileName
        await rename(filePath.current, newFilePath)
        filePath.current = newFilePath
        console.log(`METADATA_EDIT event=rename_result path=${filePath.current}`)
        isUpdated ||= true
      }

      // 写入元数据
      if (
        _metadata.name != metadata.current.name ||
        _metadata.singer != metadata.current.singer ||
        _metadata.albumName != metadata.current.albumName
      ) {
        console.log(`METADATA_EDIT event=tag_write title=${_metadata.name} singer=${_metadata.singer} album=${_metadata.albumName}`)
        console.log(`METADATA_EDIT event=tag_write_path path=${filePath.current}`)
        isUpdated ||= true
        
        // 检查文件状态
        try {
          const fileStat = await stat(filePath.current)
          console.log(`METADATA_EDIT event=file_stat stat=${JSON.stringify(fileStat)}`)
        } catch (err) {
          console.log(`METADATA_EDIT event=file_stat_failed error=${err}`)
        }
        
        await writeMetadata(filePath.current, {
          name: _metadata.name,
          singer: _metadata.singer,
          albumName: _metadata.albumName,
        })
        console.log(`METADATA_EDIT event=tag_write_succeeded`)
      }
      
      // 写入封面
      if (_metadata.pic != metadata.current.pic) {
        console.log(`METADATA_EDIT event=cover_write`)
        isUpdated ||= true
        await writePic(filePath.current, _metadata.pic)
        if (_metadata.pic.startsWith(TEMP_FILE_PATH)) void unlink(_metadata.pic)
        console.log(`METADATA_EDIT event=cover_write_succeeded`)
      }
      
      // 写入歌词（含逐字歌词 lxlyric：歌词文本或逐字任一变化都需重写）
      if (_metadata.lyric != metadata.current.lyric || _metadata.lxlyric != metadata.current.lxlyric) {
        console.log(`METADATA_EDIT event=lyric_write`)
        isUpdated ||= true
        await writeLyric(filePath.current, _metadata.lyric)
        const lyricMusicInfo: any = musicInfoRef.current || {
          id: filePath.current,
          name: _metadata.name,
          singer: _metadata.singer,
          source: 'local',
        }
        void saveEditedLyric(lyricMusicInfo, {
          lyric: _metadata.lyric,
          tlyric: '',
          rlyric: '',
          lxlyric: _metadata.lxlyric,
        })
        console.log(`METADATA_EDIT event=lyric_write_succeeded length=${(_metadata.lxlyric || '').length}`)
      }
      
      console.log(`METADATA_EDIT event=save_finished`)
    } catch (err: any) {
      console.error(`METADATA_EDIT event=save_failed`)
      console.error(`METADATA_EDIT event=save_error error=${err.message}`)
      console.error(`METADATA_EDIT event=save_error stack=${err.stack || 'none'}`)
      console.error(`METADATA_EDIT event=save_context path=${filePath.current}`)
      log.error(`LIBRARY metadata_save_failed path=${filePath.current} reason=${err?.message ?? 'unknown'}`)
      toast(global.i18n.t('metadata_edit_modal_failed'), 'long')
      return
    } finally {
      setProcessing(false)
    }
    if (isUpdated) toast(global.i18n.t('metadata_edit_modal_success'), 'long')
    alertRef.current?.setVisible(false)
    props.onUpdate(_metadata)
  }

  return visible ? (
    <ConfirmAlert
      ref={alertRef}
      onConfirm={handleUpdate}
      confirmText={
        processing
          ? global.i18n.t('metadata_edit_modal_processing')
          : global.i18n.t('metadata_edit_modal_confirm')
      }
      disabledConfirm={processing}
    >
      <View style={styles.renameContent} onStartShouldSetResponder={() => true}>
        <Text style={styles.title}>{global.i18n.t('metadata_edit_modal_title')}</Text>
        <MetadataForm ref={metadataFormRef} />
      </View>
    </ConfirmAlert>
  ) : null
})

const styles = createStyle({
  renameContent: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  title: {
    marginBottom: 20,
    textAlign: 'center',
  },
})
