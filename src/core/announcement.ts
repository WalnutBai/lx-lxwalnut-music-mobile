import { getAnnouncementInfo, DEBUG_MODE, BETA_MODE, BETA_FORCE_SHOW } from '@/utils/announcement'
import announcementActions from '@/store/announcement/action'
import announcementState from '@/store/announcement/state'
import { getLocalAnnouncementId, saveLocalAnnouncementId } from '@/utils/data'
import { showAnnouncementModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'

const logger = (msg: string, ...args: any[]) => {
  console.log(`[Announcement] ${msg}`, ...args)
}

export const showModal = async () => {
  logger('========== showModal 开始 ==========')
  logger('1. 当前 showModal 状态:', announcementState.showModal)
  logger(
    '2. announcementInfo:',
    announcementState.announcementInfo
      ? {
          id: announcementState.announcementInfo.announcementId,
          title: announcementState.announcementInfo.title,
        }
      : 'null'
  )

  if (announcementState.showModal) {
    logger('3. 弹窗已展示，跳过')
    logger('========== showModal 结束（跳过） ==========')
    return
  }

  // 弹窗展示时保存 ID（强制显示模式下不保存）
  if (announcementState.announcementInfo && !BETA_FORCE_SHOW) {
    const id = announcementState.announcementInfo.announcementId
    logger('4. 弹窗展示，立即保存 ID:', id)
    saveLocalAnnouncementId(id)
    announcementActions.setLocalAnnouncementId(id)
    const verifyId = await getLocalAnnouncementId()
    logger('5. ID 已保存，验证读取:', verifyId)
  } else if (BETA_FORCE_SHOW) {
    logger('4. 强制显示模式，跳过 ID 保存')
  } else {
    logger('4. announcementInfo 为空，跳过 ID 保存')
  }

  announcementActions.setShowModal(true)
  logger('6. 已设置 showModal 为 true')
  logger('7. 调用 showAnnouncementModal...')

  const success = await showAnnouncementModal()
  logger('8. showAnnouncementModal 返回:', success)

  if (!success) {
    logger('9. 弹窗展示失败，重置状态')
    announcementActions.setShowModal(false)
  } else {
    logger('9. 弹窗展示成功')
  }
  logger('========== showModal 结束 ==========')
}

export const hideModal = (componentId: string) => {
  logger('关闭弹窗')
  if (!announcementState.showModal) return
  announcementActions.setShowModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkAnnouncement = async (silent = false) => {
  logger('========== 开始检查公告 ==========')
  logger('DEBUG_MODE:', DEBUG_MODE)
  logger('silent:', silent)
  announcementActions.setAnnouncementInfo({ status: 'checking' })

  try {
    const announcementInfo = await getAnnouncementInfo()
    logger('获取到远程公告信息')
    logger('- ID:', announcementInfo?.announcementId)
    logger('- 标题:', announcementInfo?.title)
    logger(
      '- 内容(首段):',
      Array.isArray(announcementInfo?.content)
        ? announcementInfo.content[0]?.substring(0, 100)
        : typeof announcementInfo?.content === 'string'
          ? announcementInfo.content.substring(0, 100)
          : '非文本内容'
    )

    // ID 为空、null、undefined、false 时，完全禁用公告，不做任何处理
    if (
      !announcementInfo ||
      !announcementInfo.announcementId ||
      announcementInfo.announcementId === 'false'
    ) {
      logger('announcementId 为空或 "false"，公告功能已禁用')
      announcementActions.setAnnouncementInfo({ status: 'idle' })
      return
    }

    // 调试模式：直接弹出，忽略ID检查
    if (DEBUG_MODE && !BETA_MODE) {
      logger('调试模式：强制展示弹窗（忽略 ID 检查）')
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
      logger('内测版模式')

      // 强制显示模式：每次启动都弹出，不保存ID
      if (BETA_FORCE_SHOW) {
        logger('强制显示模式：每次启动展示弹窗（可关闭但下次仍弹出）')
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
      logger('本地 ID:', localId)
      logger('公告 ID:', announcementInfo.announcementId)

      if (localId !== announcementInfo.announcementId) {
        logger('ID 不一致 → 需要展示弹窗')
        announcementActions.setAnnouncementInfo({
          announcementInfo,
          status: 'idle',
        })
        if (!silent) {
          await showModal()
        }
      } else {
        logger('ID 一致 → 跳过，不展示弹窗')
        announcementActions.setAnnouncementInfo({ status: 'idle' })
      }
      return
    }

    // 正常模式：检查ID是否变化
    const localId = await getLocalAnnouncementId()
    logger('本地 ID:', localId)
    logger('远程 ID:', announcementInfo.announcementId)

    if (localId !== announcementInfo.announcementId) {
      logger('ID 不一致 → 需要展示弹窗')
      logger('执行 ID 更换:', localId, '→', announcementInfo.announcementId)
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })

      if (!silent) {
        await showModal()
      }
    } else {
      logger('ID 一致 → 跳过，不展示弹窗')
      announcementActions.setAnnouncementInfo({ status: 'idle' })
    }
  } catch (err) {
    console.error('[Announcement] 检查失败:', err instanceof Error ? err.message : err)
    announcementActions.setAnnouncementInfo({ status: 'error' })
  }
  logger('========== 公告检查完成 ==========')
}

export const dismissAnnouncement = async () => {
  logger('dismissAnnouncement 被调用')
  logger('announcementState.announcementInfo:', announcementState.announcementInfo)

  // 强制显示模式下不保存ID，下次启动仍会弹出
  if (BETA_FORCE_SHOW) {
    logger('强制显示模式，跳过 ID 保存')
    return
  }

  if (announcementState.announcementInfo) {
    const oldId = announcementState.announcementInfo.announcementId
    logger('关闭弹窗并保存 ID:', oldId)
    saveLocalAnnouncementId(oldId)
    announcementActions.setLocalAnnouncementId(oldId)
    const verifyId = await getLocalAnnouncementId()
    logger('ID 已保存，验证读取:', verifyId)
  } else {
    logger('announcementInfo 为空，无法保存 ID')
  }
}

// 测试用：清除本地公告ID，下次启动会重新弹出
export const resetAnnouncementForTest = () => {
  saveLocalAnnouncementId(null)
  announcementActions.setLocalAnnouncementId(null)
  logger('本地 ID 已重置（测试用）')
}

// 测试用：强制显示公告弹窗（不检查ID）
export const forceShowAnnouncement = async () => {
  logger('强制展示公告弹窗')
  try {
    const announcementInfo = await getAnnouncementInfo()
    if (announcementInfo) {
      logger('获取到公告:', announcementInfo.announcementId)
      announcementActions.setAnnouncementInfo({
        announcementInfo,
        status: 'idle',
      })
      // 先重置状态，再显示
      announcementActions.setShowModal(false)
      showModal()
    }
  } catch (err) {
    console.error('[Announcement] 强制展示失败:', err instanceof Error ? err.message : err)
  }
}

// 测试用：重新检查公告（可多次调用）
export const recheckAnnouncement = async () => {
  logger('重新检查公告')
  // 先重置 showModal 状态
  announcementActions.setShowModal(false)
  await checkAnnouncement(false)
}

// 用户手动点击公告按钮
export const openAnnouncement = async () => {
  logger('========== 用户手动打开公告 ==========')
  logger('1. 当前 showModal 状态:', announcementState.showModal)
  logger(
    '2. 当前 announcementInfo:',
    announcementState.announcementInfo
      ? {
          id: announcementState.announcementInfo.announcementId,
          title: announcementState.announcementInfo.title,
          hasContent: !!announcementState.announcementInfo.content,
        }
      : 'null'
  )
  logger('3. 当前 status:', announcementState.status)

  // 先重置状态，确保可以重新打开
  announcementActions.setShowModal(false)
  logger('4. 已重置 showModal 为 false')

  // 如果没有公告数据，先获取
  if (!announcementState.announcementInfo) {
    logger('5. announcementInfo 为空，正在获取公告数据...')
    try {
      const info = await getAnnouncementInfo()
      if (info) {
        logger('6. 获取到公告:', info.announcementId, info.title)
        announcementActions.setAnnouncementInfo({
          announcementInfo: info,
          status: 'idle',
        })
        logger(
          '7. 已设置 announcementInfo，验证状态:',
          announcementState.announcementInfo ? '有值' : 'null'
        )
      } else {
        logger('6. 获取公告失败或无公告数据，中止')
        return
      }
    } catch (err) {
      console.error('[Announcement] 获取公告失败:', err instanceof Error ? err.message : err)
      return
    }
  } else {
    logger('5. announcementInfo 已存在，跳过获取')
  }

  logger('8. 开始调用 showModal...')
  logger(
    '9. showModal 调用前状态 - showModal:',
    announcementState.showModal,
    'announcementInfo:',
    announcementState.announcementInfo ? '有值' : 'null'
  )

  await showModal()

  logger('10. showModal 执行完毕')
  logger('11. 最终状态 - showModal:', announcementState.showModal)
  logger('========== 用户手动打开公告结束 ==========')
}
