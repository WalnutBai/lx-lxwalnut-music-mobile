import { getAnnouncementInfo, DEBUG_MODE, BETA_MODE, BETA_FORCE_SHOW } from '@/utils/announcement'
import announcementActions from '@/store/announcement/action'
import announcementState from '@/store/announcement/state'
import { getLocalAnnouncementId, saveLocalAnnouncementId } from '@/utils/data'
import { showAnnouncementModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'

export const showModal = async () => {
  if (announcementState.showModal) return

  // 弹窗展示时保存 ID（强制显示模式下不保存）
  if (announcementState.announcementInfo && !BETA_FORCE_SHOW) {
    const id = announcementState.announcementInfo.announcementId
    saveLocalAnnouncementId(id)
    announcementActions.setLocalAnnouncementId(id)
  }

  announcementActions.setShowModal(true)

  const success = await showAnnouncementModal()

  if (!success) {
    announcementActions.setShowModal(false)
  }
}

export const hideModal = (componentId: string) => {
  if (!announcementState.showModal) return
  announcementActions.setShowModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkAnnouncement = async (silent = false) => {
  announcementActions.setAnnouncementInfo({ status: 'checking' })

  try {
    const announcementInfo = await getAnnouncementInfo()

    // ID 为空、null、undefined、false 时，完全禁用公告，不做任何处理
    if (
      !announcementInfo ||
      !announcementInfo.announcementId ||
      announcementInfo.announcementId === 'false'
    ) {
      announcementActions.setAnnouncementInfo({ status: 'idle' })
      return
    }

    // 调试模式：直接弹出，忽略ID检查
    if (DEBUG_MODE && !BETA_MODE) {
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })
      if (!silent) {
        await showModal()
      }
      return
    }

    // 内测版模式
    if (BETA_MODE) {
      // 强制显示模式：每次启动都弹出，不保存ID
      if (BETA_FORCE_SHOW) {
        announcementActions.setAnnouncementInfo({
          announcementInfo,
          status: 'idle',
        })
        if (!silent) {
          await showModal()
        }
        return
      }

      // 非强制显示：检查ID是否变化
      const localId = await getLocalAnnouncementId()

      if (localId !== announcementInfo.announcementId) {
        announcementActions.setAnnouncementInfo({
          announcementInfo,
          status: 'idle',
        })
        if (!silent) {
          await showModal()
        }
      } else {
        announcementActions.setAnnouncementInfo({ status: 'idle' })
      }
      return
    }

    // 正常模式：检查ID是否变化
    const localId = await getLocalAnnouncementId()

    if (localId !== announcementInfo.announcementId) {
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })

      if (!silent) {
        await showModal()
      }
    } else {
      announcementActions.setAnnouncementInfo({ status: 'idle' })
    }
  } catch (err) {
    console.error('[Announcement] Check failed:', err instanceof Error ? err.message : err)
    announcementActions.setAnnouncementInfo({ status: 'error' })
  }
}

export const dismissAnnouncement = async () => {
  // 强制显示模式下不保存ID，下次启动仍会弹出
  if (BETA_FORCE_SHOW) return

  if (announcementState.announcementInfo) {
    const oldId = announcementState.announcementInfo.announcementId
    saveLocalAnnouncementId(oldId)
    announcementActions.setLocalAnnouncementId(oldId)
  }
}

// 测试用：清除本地公告ID，下次启动会重新弹出
export const resetAnnouncementForTest = () => {
  saveLocalAnnouncementId(null)
  announcementActions.setLocalAnnouncementId(null)
}

// 测试用：强制显示公告弹窗（不检查ID）
export const forceShowAnnouncement = async () => {
  try {
    const announcementInfo = await getAnnouncementInfo()
    if (announcementInfo) {
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })
      // 先重置状态，再显示
      announcementActions.setShowModal(false)
      showModal()
    }
  } catch (err) {
    console.error('[Announcement] Force show failed:', err instanceof Error ? err.message : err)
  }
}

// 测试用：重新检查公告（可多次调用）
export const recheckAnnouncement = async () => {
  // 先重置 showModal 状态
  announcementActions.setShowModal(false)
  await checkAnnouncement(false)
}

// 用户手动点击公告按钮
export const openAnnouncement = async () => {
  // 先重置状态，确保可以重新打开
  announcementActions.setShowModal(false)

  // 如果没有公告数据，先获取
  if (!announcementState.announcementInfo) {
    try {
      const info = await getAnnouncementInfo()
      if (info) {
        announcementActions.setAnnouncementInfo({
          announcementInfo: info,
          status: 'idle',
        })
      } else {
        return
      }
    } catch (err) {
      console.error(
        '[Announcement] Get announcement failed:',
        err instanceof Error ? err.message : err
      )
      return
    }
  }

  await showModal()
}
