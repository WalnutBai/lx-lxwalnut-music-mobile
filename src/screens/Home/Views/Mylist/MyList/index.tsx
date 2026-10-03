import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import ListMenu, { type ListMenuType, type Position } from './ListMenu'
import ListNameEdit, { type ListNameEditType } from './ListNameEdit'
import List from './List'
import ListImportExport, { type ListImportExportType } from './ListImportExport'
import { handleRemove, handleSync } from './listAction'
import ListMusicSort, { type ListMusicSortType } from './ListMusicSort'
import DuplicateMusic, { type DuplicateMusicType } from './DuplicateMusic'

export interface MyListToolsType {
  /** 在指定屏幕位置弹出歌单操作菜单（新建/重命名/排序/去重/导入导出/同步/删除） */
  showMenu: (info: { listInfo: LX.List.MyListInfo; index: number }, position: Position) => void
  /** 弹出新建歌单弹窗（position 为插入位置） */
  showCreate: (position: number) => void
}

interface MyListProps {
  /**
   * 只挂载菜单/编辑弹层栈、不渲染歌单列表（样式四歌单管理三点菜单复用，2026-10-03）。
   * 默认 true 保持原行为：列表 + changeLoveListVisible 事件懒挂载。
   */
  showList?: boolean
}

const MyList = forwardRef<MyListToolsType, MyListProps>(({ showList = true }, ref) => {
  const [visible, setVisible] = useState(!showList)
  const listMenuRef = useRef<ListMenuType>(null)
  const listNameEditRef = useRef<ListNameEditType>(null)
  const listMusicSortRef = useRef<ListMusicSortType>(null)
  const duplicateMusicRef = useRef<DuplicateMusicType>(null)
  const listImportExportRef = useRef<ListImportExportType>(null)

  useImperativeHandle(ref, () => ({
    showMenu: (info, position) => {
      listMenuRef.current?.show(info, position)
    },
    showCreate: (position) => {
      listNameEditRef.current?.showCreate(position)
    },
  }))

  useEffect(() => {
    let isInited = false
    const changeVisible = (visibleList: boolean) => {
      if (visibleList && !isInited) {
        requestAnimationFrame(() => {
          setVisible(true)
        })
        isInited = true
      }
    }
    global.app_event.on('changeLoveListVisible', changeVisible)
    return () => {
      global.app_event.off('changeLoveListVisible', changeVisible)
    }
  }, [])

  return visible ? (
    <>
      {showList ? (
        <List onShowMenu={(info, position) => listMenuRef.current?.show(info, position)} />
      ) : null}
      <ListNameEdit ref={listNameEditRef} />
      <ListMusicSort ref={listMusicSortRef} />
      <DuplicateMusic ref={duplicateMusicRef} />
      <ListImportExport ref={listImportExportRef} />
      <ListMenu
        ref={listMenuRef}
        onNew={(index) => listNameEditRef.current?.showCreate(index)}
        onRename={(info) => listNameEditRef.current?.show(info)}
        onSort={(info) => listMusicSortRef.current?.show(info)}
        onDuplicateMusic={(info) => duplicateMusicRef.current?.show(info)}
        onImport={(info, position) => listImportExportRef.current?.import(info, position)}
        onExport={(info, position) => listImportExportRef.current?.export(info, position)}
        onRemove={(info) => {
          handleRemove(info)
        }}
        onSync={(info) => {
          handleSync(info)
        }}
        onSelectLocalFile={(info, position) =>
          listImportExportRef.current?.selectFile(info, position)
        }
      />
      {/* <ImportExport actionType={actionType} visible={isShowChoosePath} hide={() => setShowChoosePath(false)} selectedListRef={selectedListRef} /> */}
    </>
  ) : null
})

MyList.displayName = 'MyList'

export default MyList
