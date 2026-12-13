import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'

import Text from '@/components/common/Text'
import Modal, { type ModalType } from '@/components/common/Modal'
import { useAk } from '../../prts/useAk'
import { getBackupHistory, subscribeBackupHistory, type BackupRecord } from './history'

export interface BackupHistoryPanelType {
  show: () => void
}

const formatTime = (time: number): string => {
  const d = new Date(time)
  const p = (n: number) => `${n}`.padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export default forwardRef<BackupHistoryPanelType>((_props, ref) => {
  const { ak, s } = useAk()
  const modalRef = useRef<ModalType>(null)
  const [list, setList] = useState<BackupRecord[]>(() => getBackupHistory())

  useImperativeHandle(ref, () => ({
    show() {
      setList(getBackupHistory())
      modalRef.current?.setVisible(true)
      const off = subscribeBackupHistory(setList)
      setTimeout(off, 60_000)
    },
  }))

  return (
    <Modal ref={modalRef} bgColor="rgba(0,0,0,0.6)">
      <View
        style={{
          marginHorizontal: s(18),
          marginTop: s(90),
          maxHeight: '70%',
          backgroundColor: ak.surface,
          borderWidth: s(1),
          borderColor: ak.border,
        }}
      >
        <Text size={13} color={ak.fg} style={{ padding: s(12), fontWeight: '700' }}>
          备份记录
        </Text>
        <ScrollView contentContainerStyle={{ paddingHorizontal: s(12), paddingBottom: s(14) }}>
          {list.length === 0 ? (
            <Text size={11} color={ak.fgSubtle} style={{ paddingVertical: s(10) }}>
              暂无记录
            </Text>
          ) : (
            list.map((item) => (
              <View
                key={item.id}
                style={{
                  flexDirection: 'row',
                  paddingVertical: s(8),
                  borderTopWidth: s(1),
                  borderTopColor: ak.borderSubtle,
                }}
              >
                <Text size={11} color={ak.fg} style={{ flex: 1 }} numberOfLines={1}>
                  {item.label ?? (item.action === 'import' ? '导入' : '导出')}
                </Text>
                <Text size={10} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
                  {formatTime(item.time)}
                </Text>
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  )
})
