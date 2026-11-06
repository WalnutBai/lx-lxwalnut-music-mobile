import { forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback } from 'react'
import { View, ScrollView, TextInput } from 'react-native'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle, toast, confirmDialog } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { listDirectories, createDirectory, deleteDirectory } from '@/utils/webdav'
import { useI18n } from '@/lang'

export interface WebDavDirPickerType {
  show: (currentPath: string) => void
}

interface Props {
  onSelect: (path: string) => void
}

export default forwardRef<WebDavDirPickerType, Props>(({ onSelect }, ref) => {
  const alertRef = useRef<ConfirmAlertType>(null)
  const hidingRef = useRef(false)
  const [visible, setVisible] = useState(false)
  const [currentPath, setCurrentPath] = useState('/')
  const [dirNames, setDirNames] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const theme = useTheme()
  const t = useI18n()

  const loadDirs = useCallback(async (path: string) => {
    setLoading(true)
    try {
      const list = await listDirectories(path)
      setDirNames(list)
    } catch (error: any) {
      toast(`读取目录失败: ${error?.message ?? String(error)}`, 'long')
      setDirNames([])
    } finally {
      setLoading(false)
    }
  }, [])

  useImperativeHandle(ref, () => ({
    show(currentPath: string) {
      const p = currentPath && currentPath.startsWith('/') ? currentPath : '/'
      setCurrentPath(p)
      setCreating(false)
      setNewName('')
      setVisible(true)
      alertRef.current?.setVisible(true)
      void loadDirs(p)
    },
  }))

  useEffect(() => {
    if (visible) alertRef.current?.setVisible(true)
  }, [visible])

  const handleHide = () => {
    if (hidingRef.current) return
    hidingRef.current = true
    setVisible(false)
    alertRef.current?.setVisible(false)
    Promise.resolve().then(() => {
      hidingRef.current = false
    })
  }

  const navigate = (name: string) => {
    const child = `${currentPath.replace(/\/+$/, '')}/${name}`
    setCurrentPath(child)
    setCreating(false)
    void loadDirs(child)
  }

  const goUp = () => {
    if (currentPath === '/' || currentPath === '') return
    const parent = currentPath.replace(/\/+$/, '')
    const index = parent.lastIndexOf('/')
    const p = index <= 0 ? '/' : parent.substring(0, index)
    setCurrentPath(p)
    setCreating(false)
    void loadDirs(p)
  }

  const handleCreate = async () => {
    const name = newName.trim()
    if (!name) {
      toast('请输入文件夹名称', 'short')
      return
    }
    const target = `${currentPath.replace(/\/+$/, '')}/${name}`
    try {
      await createDirectory(target)
      setNewName('')
      setCreating(false)
      toast('文件夹已创建', 'short')
      void loadDirs(currentPath)
    } catch (error: any) {
      toast(`创建失败: ${error?.message ?? String(error)}`, 'long')
    }
  }

  const handleConfirm = () => {
    onSelect(currentPath)
    handleHide()
  }

  const handleDelete = async () => {
    if (currentPath === '/' || currentPath === '') return
    const ok = await confirmDialog({
      title: '删除文件夹',
      message: `确定要删除 "${currentPath}" 及其所有内容吗？此操作不可恢复。`,
      cancelButtonText: '取消',
      confirmButtonText: '删除',
    })
    if (!ok) return
    try {
      await deleteDirectory(currentPath)
      toast('文件夹已删除', 'short')
      goUp()
    } catch (error: any) {
      toast(`删除失败: ${error?.message ?? String(error)}`, 'long')
    }
  }

  return (
    <ConfirmAlert
      ref={alertRef}
      width="92%"
      title={t('setting_sync_webdav_dir_title')}
      confirmText={t('setting_sync_webdav_dir_confirm')}
      cancelText={t('cancel')}
      onConfirm={handleConfirm}
      onCancel={handleHide}
      onHide={handleHide}
    >
      <View style={styles.container}>
        <Text style={styles.path} size={12} color={theme['c-font-label']}>
          当前路径: {currentPath}
        </Text>
        <View style={styles.row}>
          <Button
            style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
            onPress={goUp}
            disabled={currentPath === '/'}
          >
            <Text color={theme['c-button-font']}>返回上级</Text>
          </Button>
          <Button
            style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
            onPress={() => setCreating((v) => !v)}
          >
            <Text color={theme['c-button-font']}>新建文件夹</Text>
          </Button>
          <Button
            style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
            onPress={handleDelete}
            disabled={currentPath === '/'}
          >
            <Text color={theme['c-button-font']}>删除文件夹</Text>
          </Button>
        </View>
        {creating ? (
          <View style={styles.row}>
            <TextInput
              style={[
                styles.input,
                {
                  color: theme['c-font'],
                  borderColor: theme['c-border-background'],
                  fontFamily: theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined,
                },
              ]}
              value={newName}
              onChangeText={setNewName}
              placeholder={t('setting_sync_webdav_dir_name_placeholder')}
              placeholderTextColor={theme['c-font-label']}
              placeholderTextStyle={
                theme['font-family'] ? { fontFamily: CUSTOM_FONT_FAMILY } : undefined
              }
              autoFocus
            />
            <Button
              style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
              onPress={handleCreate}
            >
              <Text color={theme['c-button-font']}>确定</Text>
            </Button>
          </View>
        ) : null}
        <ScrollView style={styles.list}>
          {loading ? (
            <Text style={styles.item} color={theme['c-font-label']}>
              加载中...
            </Text>
          ) : dirNames.length === 0 ? (
            <Text style={styles.item} color={theme['c-font-label']}>
              （无子目录，可直接选择此目录）
            </Text>
          ) : (
            dirNames.map((name) => (
              <Button key={name} style={styles.dirBtn} onPress={() => navigate(name)}>
                <View style={styles.dirRow}>
                  <SvgIcon
                    name="folder"
                    size={18}
                    color={theme['c-button-font']}
                    style={styles.dirIcon}
                  />
                  <Text color={theme['c-button-font']}>{name}</Text>
                </View>
              </Button>
            ))
          )}
        </ScrollView>
      </View>
    </ConfirmAlert>
  )
})

const styles = createStyle({
  container: {
    flexShrink: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
  path: {
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginBottom: 8,
  },
  actionBtn: {
    marginRight: 8,
    paddingLeft: 10,
    paddingRight: 10,
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 4,
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 120,
    borderWidth: 1,
    borderRadius: 4,
    paddingLeft: 8,
    paddingRight: 8,
    paddingTop: 6,
    paddingBottom: 6,
    marginRight: 8,
  },
  list: {
    maxHeight: 260,
  },
  item: {
    paddingTop: 8,
    paddingBottom: 8,
  },
  dirBtn: {
    alignItems: 'flex-start',
    paddingTop: 8,
    paddingBottom: 8,
  },
  dirRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dirIcon: {
    marginRight: 8,
  },
})
