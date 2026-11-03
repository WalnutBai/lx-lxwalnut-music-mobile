import { forwardRef, useImperativeHandle, useRef } from 'react'
import ListMenu, { type ListMenuType, type Position } from './ListMenu'
import ListNameEdit, { type ListNameEditType } from './ListNameEdit'
import List from './List'
import ListImportExport, { type ListImportExportType } from './ListImportExport'
import { handleRemove, handleSync } from './listAction'
import ListMusicSort, { type ListMusicSortType } from './ListMusicSort'
import DuplicateMusic, { type DuplicateMusicType } from './DuplicateMusic'

export interface MyListToolsType {
  showMenu: (info: { listInfo: LX.List.MyListInfo; index: number }, position: Position) => void
  showCreate: (position: number) => void
}

interface MyListProps {
  showList?: boolean
  onJumpToList?: () => void
}

const MyList = forwardRef<MyListToolsType, MyListProps>(
  ({ showList = true, onJumpToList }, ref) => {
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

    return (
      <>
        {showList ? (
          <List onShowMenu={(info, position) => listMenuRef.current?.show(info, position)} />
        ) : null}
        <ListNameEdit ref={listNameEditRef} onJumpToList={onJumpToList} />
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
      </>
    )
  }
)

MyList.displayName = 'MyList'

export default MyList
