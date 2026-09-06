import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { View } from 'react-native'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle, toast } from '@/utils/tools'
import { batchDownload } from '@/core/download'
import { getValidOneDriveAuth } from '@/core/oneDrive/auth'
import QualityBySource from '@/screens/Home/Views/Setting/components/QualityBySource'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'

export interface BatchDownloadModalType {
  show: (list: LX.Music.MusicInfo[]) => void
}

const BatchDownloadModal = forwardRef<BatchDownloadModalType, { onConfirm?: () => void }>(
  ({ onConfirm }, ref) => {
    const alertRef = useRef<ConfirmAlertType>(null)
    const selectedListRef = useRef<LX.Music.MusicInfo[]>([])
    const showOneDriveDownload = useSettingValue('menu.downloadOneDrive')
    const showWebDavDownload = useSettingValue('menu.downloadWebDav')
    const showWyCloudDownload = useSettingValue('menu.downloadWyCloud')
    const wyCookie = useSettingValue('common.wy_cookie')
    const [visible, setVisible] = useState(false)
    const [selectedTarget, setSelectedTarget] = useState<
      'local' | 'onedrive' | 'webdav' | 'wycloud'
    >('local')

    useImperativeHandle(ref, () => ({
      show(list) {
        selectedListRef.current = list
        setSelectedTarget('local')
        if (visible) alertRef.current?.setVisible(true)
        else setVisible(true)
      },
    }))

    useEffect(() => {
      if (visible) alertRef.current?.setVisible(true)
    }, [visible])

    const title = `批量下载 ${selectedListRef.current.length} 首歌曲`

    const handleConfirm = async () => {
      const target =
        selectedTarget === 'webdav'
          ? 'webdav'
          : selectedTarget === 'wycloud'
            ? 'wycloud'
            : showOneDriveDownload && selectedTarget === 'onedrive'
              ? 'onedrive'
              : 'local'
      if (target === 'onedrive') {
        try {
          await getValidOneDriveAuth()
        } catch (error: any) {
          toast(
            `OneDrive 未登录或授权已过期，请重新登录：${error.message ?? String(error)}`,
            'long'
          )
          return
        }
      }
      if (target === 'wycloud' && !wyCookie) {
        toast('未设置网易云 Cookie，请先登录网易云音乐', 'long')
        return
      }
      alertRef.current?.setVisible(false)
      void batchDownload(selectedListRef.current, target)
      onConfirm?.()
    }

    return visible ? (
      <ConfirmAlert ref={alertRef} onConfirm={handleConfirm} onHide={() => setVisible(false)}>
        <View style={styles.content}>
          <Text style={styles.title}>{title}</Text>
          {showOneDriveDownload || showWebDavDownload || showWyCloudDownload ? (
            <View style={styles.group}>
              <CheckBox
                marginRight={8}
                check={selectedTarget === 'local'}
                label="下载到本地"
                onChange={() => setSelectedTarget('local')}
                need
              />
              {showOneDriveDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'onedrive'}
                  label="下载到 OneDrive"
                  onChange={() => setSelectedTarget('onedrive')}
                  need
                />
              ) : null}
              {showWebDavDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'webdav'}
                  label="下载到 WebDAV"
                  onChange={() => setSelectedTarget('webdav')}
                  need
                />
              ) : null}
              {showWyCloudDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'wycloud'}
                  label="下载到网易云盘"
                  onChange={() => setSelectedTarget('wycloud')}
                  need
                />
              ) : null}
            </View>
          ) : null}
          <SubTitle title="下载音质">
            <QualityBySource kind="download" />
          </SubTitle>
        </View>
      </ConfirmAlert>
    ) : null
  }
)

const styles = createStyle({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  title: {
    marginBottom: 8,
  },
  group: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    marginBottom: 8,
  },
})

export default BatchDownloadModal
