import { getAnnouncementInfo, DEBUG_MODE, BETA_MODE, BETA_FORCE_SHOW } from '@/utils/announcement'
import announcementActions from '@/store/announcement/action'
import announcementState from '@/store/announcement/state'
import { getLocalAnnouncementId, saveLocalAnnouncementId } from '@/utils/data'
import { showAnnouncementModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'

export const showModal = async () => {
  if (announcementState.showModal) return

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

    if (
      !announcementInfo ||
      !announcementInfo.announcementId ||
      announcementInfo.announcementId === 'false'
    ) {
      announcementActions.setAnnouncementInfo({ status: 'idle' })
      return
    }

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

    if (BETA_MODE) {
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
  if (BETA_FORCE_SHOW) return

  if (announcementState.announcementInfo) {
    const oldId = announcementState.announcementInfo.announcementId
    saveLocalAnnouncementId(oldId)
    announcementActions.setLocalAnnouncementId(oldId)
  }
}

export const resetAnnouncementForTest = () => {
  saveLocalAnnouncementId(null)
  announcementActions.setLocalAnnouncementId(null)
}

export const forceShowAnnouncement = async () => {
  try {
    const announcementInfo = await getAnnouncementInfo()
    if (announcementInfo) {
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })
      announcementActions.setShowModal(false)
      showModal()
    }
  } catch (err) {
    console.error('[Announcement] Force show failed:', err instanceof Error ? err.message : err)
  }
}

export const recheckAnnouncement = async () => {
  announcementActions.setShowModal(false)
  await checkAnnouncement(false)
}

export const openAnnouncement = async () => {
  announcementActions.setShowModal(false)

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
